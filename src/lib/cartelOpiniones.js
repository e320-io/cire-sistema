import QRCode from "qrcode";
import { TRAZOS } from "../components/agenda/logoTrazos.js";

// Cartel de opiniones (con QR) para imprimir y dejar en cada sucursal. Fondo profundo con los colores de /agendar
// de cada sucursal, logo oficial blanco, QR en caja blanca y estrellas del color brillante de la sucursal.
const TEMAS = {
  coapa:   { fondo: "#4B2380", glow: "#7A47B8", brillo: "#FFFFFF", tinta: "#2E1150", suave: "#E4D6F7" },
  valle:   { fondo: "#A04566", glow: "#F7A7C3", brillo: "#F7A7C3", tinta: "#45182B", suave: "#FBE3EC" },
  oriente: { fondo: "#9B3A6A", glow: "#F2438F", brillo: "#F2438F", tinta: "#451230", suave: "#F9D6E7" },
  polanco: { fondo: "#8B3F82", glow: "#F4A6E3", brillo: "#F4A6E3", tinta: "#3E1A3A", suave: "#F9DDF3" },
  metepec: { fondo: "#0F7F7D", glow: "#14D0CF", brillo: "#14D0CF", tinta: "#0B3F3E", suave: "#CDF3F2" },
};
const NEUTRO = { fondo: "#6D1736", glow: "#9B3A6A", brillo: "#FFFFFF", tinta: "#6D1736", suave: "#F3D9E2" };
const FUENTE = "Poppins, system-ui, sans-serif";

const cargar = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const rect = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };

export async function cartelPng(s, url) {
  const T = TEMAS[String(s.slug || "").toLowerCase()] || NEUTRO;
  if (document.fonts?.load) { try { await Promise.all([document.fonts.load(`800 80px Poppins`), document.fonts.load(`500 40px Poppins`), document.fonts.load(`600 40px Poppins`)]); } catch {} }
  const qr = await cargar(await QRCode.toDataURL(url, { width: 900, margin: 1, errorCorrectionLevel: "M" }));
  const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1920" width="1000" height="1000" fill="#fff">${TRAZOS.map((d) => `<path d="${d}"/>`).join("")}</svg>`;
  const logo = await cargar("data:image/svg+xml;charset=utf-8," + encodeURIComponent(logoSvg));

  const W = 1200, H = 1700;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = T.fondo; g.fillRect(0, 0, W, H);
  let gr = g.createRadialGradient(W / 2, 0, 0, W / 2, 0, 1000);
  gr.addColorStop(0, T.glow + "99"); gr.addColorStop(1, T.glow + "00");
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  gr = g.createRadialGradient(W, H, 0, W, H, 700);
  gr.addColorStop(0, T.glow + "55"); gr.addColorStop(1, T.glow + "00");
  g.fillStyle = gr; g.fillRect(0, 0, W, H);

  g.textAlign = "center"; g.fillStyle = "#fff";
  g.drawImage(logo, W / 2 - 230, 40, 460, 460);

  g.font = `800 92px ${FUENTE}`; g.fillText("¿Cómo fue", W / 2, 600); g.fillText("tu experiencia?", W / 2, 705);
  g.font = `500 40px ${FUENTE}`; g.fillStyle = T.suave; g.fillText("Tu opinión nos ayuda a cuidarte mejor", W / 2, 775);

  g.font = `400 70px ${FUENTE}`; g.fillStyle = T.brillo;
  g.fillText("★  ★  ★  ★  ★", W / 2, 875);

  const q = 520, cx = (W - q - 80) / 2, cy = 890;
  g.save(); g.shadowColor = "rgba(0,0,0,.28)"; g.shadowBlur = 40; g.shadowOffsetY = 14;
  g.fillStyle = "#fff"; rect(g, cx, cy, q + 80, q + 80, 56); g.fill(); g.restore();
  g.drawImage(qr, cx + 40, cy + 40, q, q);

  g.fillStyle = "#fff"; g.font = `600 46px ${FUENTE}`; g.fillText("Escanea y cuéntanos en 10 segundos", W / 2, 1585);

  const nom = `CIRE ${String(s.nombre || "").toUpperCase()}`;
  g.font = `700 36px ${FUENTE}`;
  const w = g.measureText(nom).width + 90;
  g.fillStyle = "rgba(255,255,255,.18)"; rect(g, W / 2 - w / 2, 1615, w, 62, 31); g.fill();
  g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 2; g.stroke();
  g.fillStyle = "#fff"; g.fillText(nom, W / 2, 1657);
  return c.toDataURL("image/png");
}
