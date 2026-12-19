import { useEffect, useRef, useState } from "react";

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
];

/**
 * Hook WebRTC para transmitir video + audio en vivo del Vendedor a todos los Compradores
 * usando la conexión Socket.IO existente (sin cuentas ni costos externos).
 */
export function useLiveWebRtc({
  socketRef,
  wsConnected,
  roomId,
  isBroadcastingHost,
  localStream,
  remoteHostAvailable,
}) {
  const hostPeersRef = useRef(new Map()); // viewerSocketId -> RTCPeerConnection
  const viewerPcRef = useRef(null);
  const viewerHostSocketRef = useRef(null);
  const localStreamRef = useRef(localStream);

  const [remoteStream, setRemoteStream] = useState(null);
  const [connectedPeersCount, setConnectedPeersCount] = useState(0);
  const [rtcState, setRtcState] = useState("IDLE"); // IDLE | BROADCASTING | CONNECTING | WATCHING

  localStreamRef.current = localStream;

  function closeAllHostPeers() {
    for (const pc of hostPeersRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    hostPeersRef.current.clear();
    setConnectedPeersCount(0);
  }

  function closeViewerPeer() {
    if (viewerPcRef.current) {
      try {
        viewerPcRef.current.close();
      } catch {
        // ignore
      }
      viewerPcRef.current = null;
    }
    viewerHostSocketRef.current = null;
    setRemoteStream(null);
  }

  // Reemplazo de cámara en caliente (sin desconectar a los espectadores)
  useEffect(() => {
    if (!isBroadcastingHost || !localStream) return;
    const newVideoTrack = localStream.getVideoTracks()[0] || null;
    const newAudioTrack = localStream.getAudioTracks()[0] || null;

    for (const pc of hostPeersRef.current.values()) {
      const senders = pc.getSenders();
      if (newVideoTrack) {
        const vSender = senders.find((s) => s.track?.kind === "video");
        if (vSender) vSender.replaceTrack(newVideoTrack).catch(() => {});
      }
      if (newAudioTrack) {
        const aSender = senders.find((s) => s.track?.kind === "audio");
        if (aSender) aSender.replaceTrack(newAudioTrack).catch(() => {});
      }
    }
  }, [isBroadcastingHost, localStream]);

  // =========================================================================
  // LADO DEL VENDEDOR (EMISOR)
  // =========================================================================
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !wsConnected) return undefined;

    if (!isBroadcastingHost || !localStream) {
      closeAllHostPeers();
      if (rtcState === "BROADCASTING") setRtcState("IDLE");
      return undefined;
    }

    setRtcState("BROADCASTING");
    socket.emit("live:webrtc_host_start", { roomId });

    async function createOfferForViewer(viewerSocketId) {
      const stream = localStreamRef.current;
      if (!stream || !viewerSocketId) return;

      const existing = hostPeersRef.current.get(viewerSocketId);
      if (existing) {
        try {
          existing.close();
        } catch {
          // ignore
        }
      }

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      hostPeersRef.current.set(viewerSocketId, pc);
      setConnectedPeersCount(hostPeersRef.current.size);

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.onicecandidate = (ev) => {
        if (ev.candidate && socket.connected) {
          socket.emit("live:webrtc_ice", {
            targetSocketId: viewerSocketId,
            roomId,
            candidate: ev.candidate,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "closed" ||
          pc.connectionState === "disconnected"
        ) {
          hostPeersRef.current.delete(viewerSocketId);
          setConnectedPeersCount(hostPeersRef.current.size);
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit("live:webrtc_offer", {
          targetSocketId: viewerSocketId,
          roomId,
          sdp: pc.localDescription,
        });
      } catch {
        hostPeersRef.current.delete(viewerSocketId);
        setConnectedPeersCount(hostPeersRef.current.size);
      }
    }

    function handleViewerJoined({ viewerSocketId }) {
      createOfferForViewer(viewerSocketId);
    }

    async function handleViewerAnswer({ fromSocketId, sdp }) {
      const pc = hostPeersRef.current.get(fromSocketId);
      if (!pc || !sdp) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      } catch {
        // ignore
      }
    }

    async function handleHostIce({ fromSocketId, candidate }) {
      const pc = hostPeersRef.current.get(fromSocketId);
      if (!pc || !candidate) return;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore
      }
    }

    function handleViewerLeft({ viewerSocketId }) {
      const pc = hostPeersRef.current.get(viewerSocketId);
      if (pc) {
        try {
          pc.close();
        } catch {
          // ignore
        }
        hostPeersRef.current.delete(viewerSocketId);
        setConnectedPeersCount(hostPeersRef.current.size);
      }
    }

    socket.on("live:webrtc_viewer_joined", handleViewerJoined);
    socket.on("live:webrtc_answer", handleViewerAnswer);
    socket.on("live:webrtc_ice", handleHostIce);
    socket.on("live:webrtc_viewer_left", handleViewerLeft);

    return () => {
      socket.off("live:webrtc_viewer_joined", handleViewerJoined);
      socket.off("live:webrtc_answer", handleViewerAnswer);
      socket.off("live:webrtc_ice", handleHostIce);
      socket.off("live:webrtc_viewer_left", handleViewerLeft);
      socket.emit("live:webrtc_host_stop", { roomId });
      closeAllHostPeers();
      setRtcState("IDLE");
    };
  }, [wsConnected, roomId, isBroadcastingHost, Boolean(localStream)]);

  // =========================================================================
  // LADO DEL COMPRADOR (ESPECTADOR)
  // =========================================================================
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !wsConnected || isBroadcastingHost) {
      if (isBroadcastingHost) closeViewerPeer();
      return undefined;
    }

    function requestStreamFromHost() {
      setRtcState("CONNECTING");
      socket.emit("live:webrtc_viewer_ready", { roomId });
    }

    function handleHostOnline() {
      requestStreamFromHost();
    }

    function handleHostOffline() {
      closeViewerPeer();
      setRtcState("IDLE");
    }

    async function handleOfferFromHost({ fromSocketId, sdp }) {
      if (!fromSocketId || !sdp) return;
      closeViewerPeer();

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      viewerPcRef.current = pc;
      viewerHostSocketRef.current = fromSocketId;

      pc.ontrack = (ev) => {
        const incoming =
          ev.streams && ev.streams[0]
            ? ev.streams[0]
            : new MediaStream([ev.track]);
        setRemoteStream(incoming);
        setRtcState("WATCHING");
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && socket.connected) {
          socket.emit("live:webrtc_ice", {
            targetSocketId: fromSocketId,
            roomId,
            candidate: ev.candidate,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          setRemoteStream(null);
          setRtcState("IDLE");
        }
      };

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("live:webrtc_answer", {
          targetSocketId: fromSocketId,
          roomId,
          sdp: pc.localDescription,
        });
      } catch {
        closeViewerPeer();
        setRtcState("IDLE");
      }
    }

    async function handleViewerIce({ candidate }) {
      if (!viewerPcRef.current || !candidate) return;
      try {
        await viewerPcRef.current.addIceCandidate(
          new RTCIceCandidate(candidate)
        );
      } catch {
        // ignore
      }
    }

    socket.on("live:webrtc_host_online", handleHostOnline);
    socket.on("live:webrtc_host_offline", handleHostOffline);
    socket.on("live:webrtc_offer", handleOfferFromHost);
    socket.on("live:webrtc_ice", handleViewerIce);

    if (remoteHostAvailable) {
      requestStreamFromHost();
    }

    return () => {
      socket.off("live:webrtc_host_online", handleHostOnline);
      socket.off("live:webrtc_host_offline", handleHostOffline);
      socket.off("live:webrtc_offer", handleOfferFromHost);
      socket.off("live:webrtc_ice", handleViewerIce);
      closeViewerPeer();
      setRtcState("IDLE");
    };
  }, [wsConnected, roomId, isBroadcastingHost, remoteHostAvailable]);

  return {
    remoteStream,
    connectedPeersCount,
    rtcState,
  };
}
