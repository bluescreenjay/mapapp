/**
 * "Sticker" pins drawn on canvas and registered as map images (specs/10).
 * Image ids encode everything needed to draw them, so `styleimagemissing` can lazily create any pin.
 */
export type Theme = "light" | "dark";

export interface PinSpec {
  color: string;
  hollow: boolean; // want_to_go
  emoji: string;
  star: boolean; // rating 5
  theme: Theme;
}

const SEP = "␟"; // unit separator symbol, never in emoji/hex

export function pinId(s: PinSpec): string {
  return ["pin", s.color, s.hollow ? 1 : 0, s.emoji, s.star ? 1 : 0, s.theme].join(SEP);
}

export function parsePinId(id: string): PinSpec | null {
  const parts = id.split(SEP);
  if (parts[0] !== "pin" || parts.length !== 6) return null;
  return {
    color: parts[1],
    hollow: parts[2] === "1",
    emoji: parts[3],
    star: parts[4] === "1",
    theme: parts[5] === "dark" ? "dark" : "light",
  };
}

export const PIN_W = 46;
export const PIN_H = 52;

const INK = { light: "#1C1B19", dark: "#F3EDE1" };
const PAPER = { light: "#F5F0E6", dark: "#24221F" };
const TOMATO = "#FF5A36";

function bubblePath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const cx = x + w / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(cx + 6, y + h);
  ctx.lineTo(cx, y + h + 9); // tail
  ctx.lineTo(cx - 6, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawPin(s: PinSpec, pixelRatio = 2): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = PIN_W * pixelRatio;
  canvas.height = PIN_H * pixelRatio;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(pixelRatio, pixelRatio);

  const ink = INK[s.theme];
  const x = 5, y = 7, w = 32, h = 32, r = 11;

  ctx.save();
  if (s.star) {
    // the Must-Go sticker sits slightly askew
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate((-6 * Math.PI) / 180);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  }

  if (!s.hollow) {
    // hard offset shadow
    ctx.save();
    ctx.translate(3, 3);
    bubblePath(ctx, x, y, w, h, r);
    ctx.fillStyle = ink;
    ctx.globalAlpha = s.theme === "dark" ? 0.35 : 1;
    ctx.fill();
    ctx.restore();
  }

  bubblePath(ctx, x, y, w, h, r);
  ctx.fillStyle = s.hollow ? PAPER[s.theme] : s.color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = s.hollow ? s.color : ink;
  if (s.hollow) ctx.setLineDash([4, 3]);
  ctx.stroke();
  ctx.setLineDash([]);

  // icon
  if (s.emoji) {
    ctx.font = `17px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = s.hollow ? 0.75 : 1;
    ctx.fillText(s.emoji, x + w / 2, y + h / 2 + 1);
    ctx.globalAlpha = 1;
  } else {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 4, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
  }
  ctx.restore();

  if (s.star) {
    const sx = x + w - 1, sy = y + 1;
    ctx.beginPath();
    ctx.arc(sx, sy, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = TOMATO;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `bold 10px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("★", sx, sy + 0.5);
  }

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
