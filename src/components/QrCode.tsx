import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

interface QrCodeProps {
  value: string;
  size?: number;
}

export function QrCode({ value, size = 184 }: QrCodeProps) {
  const { modules, count } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    const cells: Array<{ x: number; y: number }> = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) {
          cells.push({ x: c, y: r });
        }
      }
    }
    return { modules: cells, count: n };
  }, [value]);

  const quiet = 2;
  const viewBoxSize = count + quiet * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      className="qr-svg"
      role="img"
      aria-label={`QR code to join room ${value}`}
    >
      <rect width={viewBoxSize} height={viewBoxSize} rx={1.5} fill="#f4ecd8" />
      <g fill="#191412">
        {modules.map((m, i) => (
          <rect key={i} x={m.x + quiet} y={m.y + quiet} width={1.04} height={1.04} />
        ))}
      </g>
    </svg>
  );
}
