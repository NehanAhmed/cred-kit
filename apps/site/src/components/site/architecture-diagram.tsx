'use client';

import { useRef } from 'react';

import {
  architectureDescription,
  architectureEdges,
  architectureNodes,
  type ArchitectureNode,
  type ArchitectureNodeId
} from '@/content/architecture';
import { gsap, useGSAP } from '@/lib/gsap';
import { prefersReducedMotion } from '@/lib/motion';

type BoxLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  nameSize: number;
  sublabelSize: number;
};

type DiagramLayout = {
  viewBox: string;
  boxes: Record<ArchitectureNodeId, BoxLayout>;
  paths: Record<string, string>;
  label: { x: number; y: number; size: number };
  titleId: string;
  descId: string;
  className: string;
};

const nodes = Object.fromEntries(architectureNodes.map((node) => [node.id, node])) as Record<
  ArchitectureNodeId,
  ArchitectureNode
>;

const wide: DiagramLayout = {
  viewBox: '0 0 720 390',
  boxes: {
    app: { x: 230, y: 8, width: 260, height: 56, nameSize: 12, sublabelSize: 10.5 },
    express: { x: 150, y: 100, width: 420, height: 64, nameSize: 12, sublabelSize: 10.5 },
    core: { x: 150, y: 200, width: 420, height: 64, nameSize: 12, sublabelSize: 10.5 },
    mongo: { x: 60, y: 316, width: 280, height: 58, nameSize: 11, sublabelSize: 9 },
    smtp: { x: 380, y: 316, width: 280, height: 58, nameSize: 11, sublabelSize: 9 }
  },
  paths: {
    'app-express': 'M360 64 V100',
    'express-core': 'M360 164 V200',
    'core-mongo': 'M360 264 V290 H200 V316',
    'core-smtp': 'M360 264 V290 H520 V316'
  },
  label: { x: 372, y: 86, size: 11 },
  titleId: 'architecture-wide-title',
  descId: 'architecture-wide-desc',
  className: 'hidden h-auto w-full sm:block'
};

const narrow: DiagramLayout = {
  viewBox: '0 0 340 400',
  boxes: {
    app: { x: 20, y: 8, width: 300, height: 54, nameSize: 11.5, sublabelSize: 9.5 },
    express: { x: 20, y: 96, width: 300, height: 62, nameSize: 12, sublabelSize: 9.5 },
    core: { x: 20, y: 192, width: 300, height: 62, nameSize: 12, sublabelSize: 9.5 },
    mongo: { x: 12, y: 316, width: 150, height: 58, nameSize: 9.2, sublabelSize: 8 },
    smtp: { x: 178, y: 316, width: 150, height: 58, nameSize: 9.2, sublabelSize: 8 }
  },
  paths: {
    'app-express': 'M170 62 V96',
    'express-core': 'M170 158 V192',
    'core-mongo': 'M170 254 V282 H87 V316',
    'core-smtp': 'M170 254 V282 H253 V316'
  },
  label: { x: 180, y: 84, size: 9.5 },
  titleId: 'architecture-narrow-title',
  descId: 'architecture-narrow-desc',
  className: 'h-auto w-full sm:hidden'
};

function NodeBox({ node, layout }: { node: ArchitectureNode; layout: BoxLayout }) {
  const center = layout.x + layout.width / 2;
  const nameY = node.sublabel ? layout.y + 24 : layout.y + layout.height / 2 + 4;

  return (
    <g data-arch-box>
      <rect
        x={layout.x}
        y={layout.y}
        width={layout.width}
        height={layout.height}
        fill="var(--code)"
        stroke="var(--border-strong)"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <text
        x={center}
        y={nameY}
        textAnchor="middle"
        fill="currentColor"
        className="font-mono text-foreground"
        fontSize={layout.nameSize}
      >
        {node.label}
      </text>
      {node.sublabel ? (
        <text
          x={center}
          y={layout.y + 43}
          textAnchor="middle"
          fill="currentColor"
          className="font-mono text-faint"
          fontSize={layout.sublabelSize}
        >
          {node.sublabel}
        </text>
      ) : null}
    </g>
  );
}

function Diagram({ layout }: { layout: DiagramLayout }) {
  return (
    <svg
      viewBox={layout.viewBox}
      width="100%"
      role="img"
      aria-labelledby={layout.titleId}
      aria-describedby={layout.descId}
      className={layout.className}
    >
      <title id={layout.titleId}>cred-kit architecture</title>
      <desc id={layout.descId}>{architectureDescription}</desc>

      {architectureEdges.map((edge) => (
        <path
          key={edge.id}
          d={layout.paths[edge.id]}
          fill="none"
          stroke="var(--ring)"
          strokeWidth={1}
          pathLength={1}
          vectorEffect="non-scaling-stroke"
          data-arch-edge
        />
      ))}

      {architectureEdges.map((edge) =>
        edge.label ? (
          <text
            key={`${edge.id}-label`}
            x={layout.label.x}
            y={layout.label.y}
            fill="currentColor"
            className="font-mono text-muted-foreground"
            fontSize={layout.label.size}
          >
            {edge.label}
          </text>
        ) : null
      )}

      {architectureNodes.map((node) => (
        <NodeBox key={node.id} node={nodes[node.id]} layout={layout.boxes[node.id]} />
      ))}
    </svg>
  );
}

export function ArchitectureDiagram() {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (
        !scope.current ||
        !document.documentElement.classList.contains('motion-ok') ||
        prefersReducedMotion()
      ) {
        return;
      }

      const boxes = gsap.utils.toArray<SVGGElement>('[data-arch-box]', scope.current);
      const edges = gsap.utils.toArray<SVGPathElement>('[data-arch-edge]', scope.current);
      if (boxes.length === 0) return;

      const timeline = gsap.timeline({
        scrollTrigger: {
          trigger: scope.current,
          start: 'top 80%',
          once: true
        }
      });

      timeline
        .to(
          boxes,
          {
            opacity: 1,
            y: 0,
            duration: 0.45,
            ease: 'power3.out',
            stagger: 0.08
          },
          0
        )
        .to(
          edges,
          {
            strokeDashoffset: 0,
            duration: 0.6,
            ease: 'power2.inOut',
            stagger: 0.06
          },
          0.08
        );

      return () => {
        timeline.kill();
      };
    },
    { scope }
  );

  return (
    <div ref={scope}>
      <Diagram layout={wide} />
      <Diagram layout={narrow} />
    </div>
  );
}
