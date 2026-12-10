import React from "react";

// Logo oficial de CIRE (CIRE_ALTA.pdf convertido a vectorial: círculo, "Arte en depilación", flor de loto y CIRE).
// Se pinta con currentColor, así toma el color de cada paleta de sucursal (blanco o tono oscuro según el fondo).
import { TRAZOS } from "./logoTrazos.js";

export default function LogoCire({ size = 150, style }) {
  return (
    <svg viewBox="0 0 1920 1920" width={size} height={size} fill="currentColor" role="img" aria-label="CIRE · Arte en depilación" style={{ display: "block", margin: "0 auto", ...style }}>
      {TRAZOS.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}
