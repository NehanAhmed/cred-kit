import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ImageResponse } from 'next/og';

import { installCommands } from '@/content/install';

export const alt = 'cred-kit — Drop-in authentication for Express';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const [sansMedium, monoRegular] = await Promise.all([
  readFile(join(process.cwd(), 'node_modules/geist/dist/fonts/geist-sans/Geist-Medium.ttf')),
  readFile(join(process.cwd(), 'node_modules/geist/dist/fonts/geist-mono/GeistMono-Regular.ttf'))
]);

const foreground = '#FAFAF9';
const muted = '#A8A29E';
const border = '#292524';

function Mark() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: 40, height: 40 }}>
      <div
        style={{
          width: 10,
          height: 32,
          borderLeft: `3px solid ${foreground}`,
          borderTop: `3px solid ${foreground}`,
          borderBottom: `3px solid ${foreground}`
        }}
      />
      <div style={{ width: 7, height: 7, borderRadius: 999, background: foreground }} />
      <div
        style={{
          width: 10,
          height: 32,
          borderRight: `3px solid ${foreground}`,
          borderTop: `3px solid ${foreground}`,
          borderBottom: `3px solid ${foreground}`
        }}
      />
    </div>
  );
}

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: '#000000',
        color: foreground,
        fontFamily: 'Geist',
        padding: '64px 72px'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Mark />
          <div style={{ fontFamily: 'Geist Mono', fontSize: 26, letterSpacing: '-0.02em' }}>
            cred-kit
          </div>
        </div>
        <div
          style={{
            fontFamily: 'Geist Mono',
            fontSize: 15,
            letterSpacing: '0.16em',
            color: muted
          }}
        >
          OPEN SOURCE · MIT
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            fontSize: 78,
            fontWeight: 500,
            lineHeight: 1.05,
            letterSpacing: '-0.035em'
          }}
        >
          <span>One router.</span>
          <span>Complete authentication</span>
        </div>
        <div style={{ marginTop: 24, fontSize: 24, lineHeight: 1.5, color: muted }}>
          Mount one router. Keep your database, your mailer and your domain.
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          border: `1px solid ${border}`,
          background: '#0A0A0A',
          padding: '18px 20px',
          fontFamily: 'Geist Mono',
          fontSize: 18
        }}
      >
        <span style={{ color: '#00C950', marginRight: 14 }}>$</span>
        <span style={{ color: foreground }}>{installCommands.pnpm}</span>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: 'Geist', data: sansMedium, style: 'normal', weight: 500 },
        { name: 'Geist Mono', data: monoRegular, style: 'normal', weight: 400 }
      ]
    }
  );
}
