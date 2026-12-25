import { useEffect, useRef, useState, useCallback } from "react";

const RTC_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export function useLiveWebRtc({
  socket,
  roomId,
  isHost = false,
  localStream = null,
  videoRef = null,
  onStageSync = null,
}) {
  const [remoteStreamActive, setRemoteStreamActive] = useState(false);
  const [connectionState, setConnectionState] = useState("idle");

  const peerConnectionsRef = useRef(new Map());
  const buyerPcRef = useRef(null);
  const localStreamRef = useRef(localStream);
  const isHostRef = useRef(isHost);

  localStreamRef.current = localStream;
  isHostRef.current = isHost;

  const cleanupPeerConnections = useCallback(() => {
    peerConnectionsRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {}
    });
    peerConnectionsRef.current.clear();

    if (buyerPcRef.current) {
      try {
        buyerPcRef.current.close();
      } catch {}
      buyerPcRef.current = null;
    }

    setRemoteStreamActive(false);
    setConnectionState("idle");
  }, []);

  const createHostOfferForViewer = useCallback(
    async (targetSocketId) => {
      const stream = localStreamRef.current;
      if (!socket || !stream || !targetSocketId) return;

      const existing = peerConnectionsRef.current.get(targetSocketId);
      if (existing) {
        try {
          existing.close();
        } catch {}
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peerConnectionsRef.current.set(targetSocketId, pc);

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit("live:webrtc_ice", {
            roomId,
            targetSocketId,
            candidate: event.candidate,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        setConnectionState(pc.connectionState);
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      socket.emit("live:webrtc_offer", {
        roomId,
        targetSocketId,
        sdp: pc.localDescription,
      });
    },
    [socket, roomId]
  );

  const requestStreamFromHost = useCallback(() => {
    if (!socket?.connected || !roomId) return;
    setRemoteStreamActive(false);
    setConnectionState("requesting");
    socket.emit("live:webrtc_ready", { roomId });
  }, [socket, roomId]);

  useEffect(() => {
    if (!socket || !roomId) return undefined;

    const handleReady = async (payload = {}) => {
      if (payload?.roomId && payload.roomId !== roomId) return;
      if (!isHostRef.current || !localStreamRef.current) return;
      const viewerId = payload?.senderSocketId;
      if (!viewerId) return;
      await createHostOfferForViewer(viewerId);
    };

    const handleOffer = async (payload = {}) => {
      if (payload?.roomId && payload.roomId !== roomId) return;
      if (isHostRef.current || !payload?.sdp) return;

      if (payload?.tourStage && typeof onStageSync === "function") {
        onStageSync(payload.tourStage);
      }

      if (buyerPcRef.current) {
        try {
          buyerPcRef.current.close();
        } catch {}
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      buyerPcRef.current = pc;
      setConnectionState("connecting");

      pc.ontrack = (event) => {
        const remoteStream =
          event.streams?.[0] || new MediaStream([event.track]);
        if (videoRef?.current) {
          videoRef.current.srcObject = remoteStream;
          videoRef.current.play().catch(() => {});
        }
        setRemoteStreamActive(true);
        setConnectionState("connected");
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && payload?.senderSocketId) {
          socket.emit("live:webrtc_ice", {
            roomId,
            targetSocketId: payload.senderSocketId,
            candidate: event.candidate,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        setConnectionState(pc.connectionState);
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "disconnected"
        ) {
          setRemoteStreamActive(false);
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit("live:webrtc_answer", {
        roomId,
        targetSocketId: payload.senderSocketId,
        sdp: pc.localDescription,
      });
    };

    const handleAnswer = async (payload = {}) => {
      if (payload?.roomId && payload.roomId !== roomId) return;
      if (!isHostRef.current || !payload?.sdp || !payload?.senderSocketId) return;
      const pc = peerConnectionsRef.current.get(payload.senderSocketId);
      if (pc) {
        await pc
          .setRemoteDescription(new RTCSessionDescription(payload.sdp))
          .catch(() => {});
      }
    };

    const handleIce = async (payload = {}) => {
      if (payload?.roomId && payload.roomId !== roomId) return;
      if (!payload?.candidate) return;
      try {
        if (isHostRef.current && payload?.senderSocketId) {
          const pc = peerConnectionsRef.current.get(payload.senderSocketId);
          if (pc) {
            await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
          }
        } else if (!isHostRef.current && buyerPcRef.current) {
          await buyerPcRef.current.addIceCandidate(
            new RTCIceCandidate(payload.candidate)
          );
        }
      } catch {}
    };

    socket.on("live:webrtc_ready", handleReady);
    socket.on("live:webrtc_offer", handleOffer);
    socket.on("live:webrtc_answer", handleAnswer);
    socket.on("live:webrtc_ice", handleIce);

    return () => {
      socket.off("live:webrtc_ready", handleReady);
      socket.off("live:webrtc_offer", handleOffer);
      socket.off("live:webrtc_answer", handleAnswer);
      socket.off("live:webrtc_ice", handleIce);
      cleanupPeerConnections();
    };
  }, [socket, roomId, createHostOfferForViewer, onStageSync, videoRef, cleanupPeerConnections]);

  // Si el host activa o cambia de cámara, notifica a los espectadores en la sala
  useEffect(() => {
    if (!isHost || !localStream || !socket?.connected || !roomId) return;
    socket.emit("live:webrtc_ready", { roomId, isHostBroadcast: true });
  }, [isHost, localStream, socket, roomId]);

  return {
    remoteStreamActive,
    connectionState,
    requestStreamFromHost,
    cleanupPeerConnections,
  };
}

export default useLiveWebRtc;
