// Agrega este bloque en el servidor Socket.IO (subastalatam-api) dentro de io.on("connection", (socket) => { ... })
const RELAY_EVENTS = [
  "live:stage_update",
  "live:webrtc_ready",
  "live:webrtc_offer",
  "live:webrtc_answer",
  "live:webrtc_ice",
];

for (const eventName of RELAY_EVENTS) {
  socket.on(eventName, (payload = {}) => {
    const { roomId, targetSocketId, ...rest } = payload;
    if (!roomId) return;
    const outgoing = { ...rest, roomId, senderSocketId: socket.id };
    if (targetSocketId) {
      io.to(targetSocketId).emit(eventName, outgoing);
    } else {
      socket.to(roomId).emit(eventName, outgoing);
    }
  });
}
