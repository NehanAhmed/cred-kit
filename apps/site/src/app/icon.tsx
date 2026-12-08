import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ImageResponse } from 'next/og';

export const size = { width: 32, height: 32 };
export const contentType = 'image/png';

const wordmark = await readFile(join(process.cwd(), 'src/fonts/InstrumentSerif-Regular.ttf'));

/**
 * Favicon: the wordmark's initial in Instrument Serif, matching the name-as-logo.
 * Full wordmark would be illegible at 16–32 px.
 */
export default function Icon() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#000000',
        color: '#FAFAF9',
        fontFamily: 'Instrument Serif',
        fontSize: 40,
        lineHeight: 1
      }}
    >
      c
    </div>,
    {
      ...size,
      fonts: [{ name: 'Instrument Serif', data: wordmark, style: 'normal', weight: 400 }]
    }
  );
}
