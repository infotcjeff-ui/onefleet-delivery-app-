"use client";

import { QRCodeSVG } from "qrcode.react";

const EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const EAN_G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const EAN_R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const EAN_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function Ean13Barcode({ code, height = 74, barWidth = 2 }: { code: string; height?: number; barWidth?: number }) {
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 13) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <QRCodeSVG value={code} size={128} level="M" includeMargin />
        <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace", fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", color: "#0f172a" }}>
          {code}
        </span>
      </div>
    );
  }
  const first = Number(digits[0]);
  const parity = EAN_PARITY[first];
  let bits = "101";
  for (let i = 1; i <= 6; i++) {
    const d = Number(digits[i]);
    bits += parity[i - 1] === "L" ? EAN_L[d] : EAN_G[d];
  }
  bits += "01010";
  for (let i = 7; i <= 12; i++) {
    bits += EAN_R[Number(digits[i])];
  }
  bits += "101";
  const svgWidth = bits.length * barWidth + 24;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
      <svg
        width={svgWidth}
        height={height + 20}
        viewBox={`0 0 ${svgWidth} ${height + 20}`}
        role="img"
        aria-label={`EAN-13 條碼 ${digits}`}
        style={{ maxWidth: "100%", height: "auto", display: "block" }}
      >
        <rect x="0" y="0" width={svgWidth} height={height + 20} fill="#ffffff" />
        {bits.split("").map((b, i) => {
          if (b !== "1") return null;
          const isGuard = i < 3 || (i >= 45 && i < 50) || i >= 92;
          return (
            <rect
              key={i}
              x={12 + i * barWidth}
              y={4}
              width={barWidth}
              height={isGuard ? height + 8 : height}
              fill="#0f172a"
            />
          );
        })}
        <text
          x={svgWidth / 2}
          y={height + 17}
          textAnchor="middle"
          fontFamily="ui-monospace, SFMono-Regular, Consolas, monospace"
          fontSize="13"
          fontWeight="600"
          fill="#0f172a"
          letterSpacing="2"
        >
          {digits}
        </text>
      </svg>
    </div>
  );
}
