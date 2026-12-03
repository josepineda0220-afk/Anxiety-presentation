import { memo, useEffect, useRef } from 'react'
import type { LaunchScene as Scene } from './rocket'

/**
 * The rocket on its pad, with the exhaust's light and smoke. The markup is the cover screen
 * design's; rocket.ts moves it every frame, so React draws it once and leaves it alone.
 */
export const LaunchScene = memo(function LaunchScene({ scene }: { scene: Scene }) {
  const sky = useRef<SVGSVGElement>(null)
  const light = useRef<HTMLCanvasElement>(null)
  const smokeBack = useRef<HTMLCanvasElement>(null)
  const smokeFront = useRef<HTMLCanvasElement>(null)

  useEffect(
    () =>
      scene.mount({
        sky: sky.current!,
        lightCanvas: light.current!,
        smokeBackCanvas: smokeBack.current!,
        smokeFrontCanvas: smokeFront.current!,
      }),
    [scene],
  )

  return (
    <>
      {/* Exhaust light on the pad & low haze (screen-blended, so it adds light) */}
      <canvas ref={light} className="fx-canvas fx-light" aria-hidden="true" />
      {/* Exhaust smoke banked behind the rocket */}
      <canvas ref={smokeBack} className="fx-canvas" aria-hidden="true" />

      {/* Full-viewport vector sky for the long trajectory and stage separation */}
      <svg ref={sky} className="sky-svg" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          {/* STAGE 2 (UPPER CREW CAPSULE) EXACT SILHOUETTE (y = -110 to -10) */}
          <path
            id="stage2Silhouette"
            d="M 0 -110 C 8 -96, 14.5 -80, 15.6 -64 L 17.4 -18 L 17.4 -9.5 L -17.4 -9.5 L -17.4 -18 L -15.6 -64 C -14.5 -80, -8 -96, 0 -110 Z"
          />

          {/* STAGE 1 (LOWER BOOSTER CAPSULE) EXACT SILHOUETTE (y = -10 to +100) */}
          <path
            id="stage1Silhouette"
            d="M -17.4 -10 L 17.4 -10 L 19.6 48 L 31.5 87 L 29.5 91 L 18.8 84 L 14 84 L 11.8 100 L -11.8 100 L -14 84 L -18.8 84 L -29.5 91 L -31.5 87 L -19.6 48 Z"
          />

          <clipPath id="stage2ShapeClip">
            <use href="#stage2Silhouette" />
          </clipPath>

          <clipPath id="stage1ShapeClip">
            <use href="#stage1Silhouette" />
          </clipPath>

          {/* WAVY HARD-EDGE COLOR REVEAL CLIPS (updated dynamically every frame) */}
          <clipPath id="wavyClipStage2">
            <path id="wavyPathStage2" d="M -50 -140 L 50 -140 L 50 -130 L -50 -130 Z" />
          </clipPath>
          <clipPath id="wavyClipStage1">
            <path id="wavyPathStage1" d="M -50 -140 L 50 -140 L 50 -130 L -50 -130 Z" />
          </clipPath>

          {/* Recessed viewport interior clip */}
          <clipPath id="viewportClip">
            <circle cx="0" cy="-44" r="10.4" />
          </clipPath>

          {/* Gradients (refined editorial aerospace palette) */}
          <linearGradient id="cabinGlass" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stopColor="#0b1830" />
            <stop offset="100%" stopColor="#1e3864" />
          </linearGradient>

          <linearGradient id="boosterFlameOuter" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff4db" stopOpacity="0.96" />
            <stop offset="22%" stopColor="#ff9947" stopOpacity="0.9" />
            <stop offset="68%" stopColor="#d94e34" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#d94e34" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="boosterFlameCore" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="48%" stopColor="#ffe8b3" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#ff9947" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="vacuumPlumeOuter" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f2f9ff" stopOpacity="0.95" />
            <stop offset="35%" stopColor="#7ec4ff" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
          </linearGradient>

          {/* Warm exhaust light washing up the booster skirt & fins */}
          <linearGradient id="underglowGrad" gradientUnits="userSpaceOnUse" x1="0" y1="102" x2="0" y2="56">
            <stop offset="0%" stopColor="#ffc57d" stopOpacity="0.95" />
            <stop offset="28%" stopColor="#ff8a45" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#ff6a2b" stopOpacity="0" />
          </linearGradient>

          {/* Heat left in the booster's engine bell after shutdown: hottest at the exit lip */}
          <linearGradient id="nozzleHeatGrad" gradientUnits="userSpaceOnUse" x1="0" y1="101" x2="0" y2="85">
            <stop offset="0%" stopColor="#ffd6a0" stopOpacity="0.95" />
            <stop offset="35%" stopColor="#ff7f36" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#b8381a" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* =========================================================
            STAGE 1: LOWER BOOSTER CAPSULE (detaches high up-right)
            ========================================================= */}
        <g id="stage1Group">
          {/* Main booster supersonic plume */}
          <g id="boosterFlameGroup" transform="translate(0, 99) scale(0, 0)" opacity="0">
            <path d="M -11 0 C -14 34, -7 86, 0 128 C 7 86, 14 34, 11 0 Z" fill="url(#boosterFlameOuter)" />
            <path d="M -6.2 0 C -7 22, -3.5 54, 0 80 C 3.5 54, 7 22, 6.2 0 Z" fill="url(#boosterFlameCore)" />
            {/* Subtle supersonic Mach shock diamonds (faint at idle, crisp at full thrust) */}
            <g id="machDiamonds">
              <polygon points="0,16 3.2,24 0,32 -3.2,24" fill="#ffffff" opacity="0.65" />
              <polygon points="0,38 2.4,45 0,52 -2.4,45" fill="#ffe8b3" opacity="0.45" />
            </g>
          </g>

          {/* Base pure black silhouette (solid #000000, zero strokes) */}
          <use href="#stage1Silhouette" fill="#000000" />

          {/* Hard wavy color layer for stage 1 */}
          <g clipPath="url(#wavyClipStage1)">
            <g clipPath="url(#stage1ShapeClip)">
              {/* Brushed aerospace metallic hull */}
              <rect x="-24" y="-12" width="48" height="100" fill="#d8dde6" />
              {/* Crisp geometric shadow facet (right side) */}
              <rect x="3" y="-12" width="21" height="100" fill="#9ea8ba" />
              {/* Subtle specular left edge highlight */}
              <rect x="-16" y="-12" width="4.5" height="100" fill="#edf0f5" opacity="0.7" />

              {/* Dark graphite interstage collar */}
              <rect x="-22" y="-11" width="44" height="16" fill="#1c2436" />
              <rect x="3" y="-11" width="19" height="16" fill="#121826" />

              {/* Refined international-orange technical racing stripe */}
              <rect x="-1.5" y="10" width="3" height="66" fill="#d94e34" />
              {/* Subtle technical horizontal panel seam */}
              <rect x="-22" y="42" width="44" height="1.2" fill="#7c879c" opacity="0.5" />

              {/* Dark thermal lower skirt */}
              <rect x="-22" y="72" width="44" height="14" fill="#232c40" />
              <rect x="3" y="72" width="19" height="14" fill="#161d2b" />

              {/* Sharp swept-back supersonic fins */}
              <polygon points="-19,48 -31.5,87 -29.5,91 -18.5,84" fill="#252f44" />
              <polygon points="-19,48 -31.5,87 -28.8,87.5 -18.8,54" fill="#d94e34" />
              <polygon points="19,48 31.5,87 29.5,91 18.5,84" fill="#171e2d" />

              {/* Main engine bell nozzle */}
              <rect x="-15" y="84" width="30" height="18" fill="#2a3449" />
              <rect x="2" y="84" width="13" height="18" fill="#182030" />
              <rect x="-15" y="96" width="30" height="4" fill="#101622" />
            </g>
          </g>

          {/* Exhaust underglow: the engine's own light catching the skirt and fins */}
          <g id="boosterUnderglow" clipPath="url(#stage1ShapeClip)" opacity="0">
            <rect x="-34" y="24" width="68" height="80" fill="url(#underglowGrad)" />
          </g>

          {/* Residual heat: the bell glows after main engine cutoff, then cools */}
          <g id="boosterNozzleGlow" clipPath="url(#stage1ShapeClip)" opacity="0">
            <rect x="-15" y="84" width="30" height="17" fill="url(#nozzleHeatGrad)" />
          </g>
        </g>

        {/* =========================================================
            STAGE 2: UPPER CREW CAPSULE + CHICK (continues soaring up-right)
            ========================================================= */}
        <g id="stage2Group">
          {/* Upper stage vacuum thruster nozzle & plume (revealed & ignited on separation) */}
          <g id="stage2ThrusterGroup" opacity="0">
            {/* Crisp vacuum engine plume */}
            <g id="stage2FlameGroup" transform="translate(0, 1) scale(0, 0)" opacity="0">
              <path d="M -7.5 0 C -11 24, -6 60, 0 92 C 6 60, 11 24, 7.5 0 Z" fill="url(#vacuumPlumeOuter)" />
              <path d="M -3.8 0 C -4.6 15, -2.5 36, 0 54 C 2.5 36, 4.6 15, 3.8 0 Z" fill="#ffffff" opacity="0.92" />
            </g>
            {/* Compact dark titanium vacuum bell nozzle tucked inside interstage */}
            <polygon points="-6,-10 6,-10 8.5,2 -8.5,2" fill="#212a3d" />
            <polygon points="1,-10 6,-10 8.5,2 1.5,2" fill="#141a28" />
          </g>

          {/* Base pure black silhouette (solid #000000, zero strokes) */}
          <use href="#stage2Silhouette" fill="#000000" />

          {/* Hard wavy color layer for stage 2 */}
          <g clipPath="url(#wavyClipStage2)">
            <g clipPath="url(#stage2ShapeClip)">
              {/* Matte alabaster crew capsule hull */}
              <rect x="-20" y="-112" width="40" height="104" fill="#ebe7df" />
              {/* Clean aerospace shadow plane */}
              <rect x="2.5" y="-112" width="18" height="104" fill="#b8c0cf" />
              {/* Crisp left rim light */}
              <rect x="-14" y="-66" width="3.8" height="58" fill="#f7f5f0" opacity="0.7" />

              {/* International-orange aerospace nose tip cap */}
              <rect x="-18" y="-112" width="36" height="24" fill="#d94e34" />
              <rect x="2.5" y="-112" width="16" height="24" fill="#b33922" />

              {/* Subtle thermal seam & lower interstage band */}
              <rect x="-20" y="-64" width="40" height="1.2" fill="#8b95a8" opacity="0.55" />
              <rect x="-20" y="-18" width="40" height="9" fill="#232c40" />
              <rect x="2.5" y="-18" width="18" height="9" fill="#151b29" />

              {/* FLUSH RECESSED AEROSPACE VIEWPORT + MINIMAL CHICK */}
              <g>
                {/* Flush dark titanium bezel (no cartoon rivets) */}
                <circle cx="0" cy="-44" r="12.2" fill="#222b3d" />
                <circle cx="0" cy="-44" r="11.1" fill="#46546e" />
                <circle cx="0" cy="-44" r="10.4" fill="url(#cabinGlass)" />

                <g clipPath="url(#viewportClip)">
                  <g id="chickGroup" transform="translate(0, 1.5)">
                    {/* Subtle warm ambient cabin light */}
                    <circle cx="0" cy="-42" r="9" fill="#eab338" opacity="0.14" />

                    {/* Delicate tiny crown feather */}
                    <path
                      d="M -1.2 -50.2 C -2.2 -52.8, -0.2 -53.2, 0.3 -51 C 1.1 -52.8, 2.6 -51.8, 1.4 -50 Z"
                      fill="#eab338"
                    />

                    {/* Shoulders & plump minimal head */}
                    <ellipse cx="0" cy="-37.2" rx="7.2" ry="6.2" fill="#d89d22" />
                    <circle cx="0" cy="-44.2" r="6.2" fill="#eab338" />
                    {/* Refined crescent shadow on right side of chick head */}
                    <path
                      d="M 1.4 -50.2 A 6.2 6.2 0 0 1 1.4 -38.2 A 5.4 6.2 0 0 0 1.4 -50.2 Z"
                      fill="#d2921a"
                      opacity="0.7"
                    />

                    {/* Subtle minimal wing tucked at lower rim */}
                    <ellipse cx="-6.2" cy="-38.5" rx="2.1" ry="3.2" transform="rotate(-16 -6.2 -38.5)" fill="#cf9019" />
                    <ellipse cx="6.2" cy="-38.5" rx="2.1" ry="3.2" transform="rotate(16 6.2 -38.5)" fill="#c28312" />

                    {/* Clean small dark eyes (minimal, non-cartoonish) */}
                    <g>
                      <circle cx="-2.4" cy="-44.9" r="1.05" fill="#151822" />
                      <circle cx="-2.7" cy="-45.25" r="0.32" fill="#ffffff" />
                      <rect className="chick-lid" x="-3.7" y="-46.2" width="2.6" height="2.6" rx="1.2" fill="#eab338" />
                    </g>
                    <g>
                      <circle cx="2.4" cy="-44.9" r="1.05" fill="#151822" />
                      <circle cx="2.1" cy="-45.25" r="0.32" fill="#ffffff" />
                      <rect className="chick-lid" x="1.1" y="-46.2" width="2.6" height="2.6" rx="1.2" fill="#eab338" />
                    </g>

                    {/* Refined geometric beak */}
                    <polygon points="-1.5,-43.1 1.5,-43.1 0,-40.9" fill="#df6828" />
                    <polygon points="-1.2,-43.1 1.2,-43.1 0,-42.1" fill="#f0893e" />
                  </g>

                  {/* Crisp diagonal specular glass reflection */}
                  <path d="M -9 -48 L -3 -54 L 0 -54 L -9 -45 Z" fill="#ffffff" opacity="0.22" />
                  <path
                    d="M -8 -43 A 9.2 9.2 0 0 1 1 -53"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="0.9"
                    strokeLinecap="round"
                    opacity="0.28"
                  />
                </g>
              </g>
            </g>
          </g>
        </g>
      </svg>

      {/* Exhaust smoke rolling in front of the rocket base */}
      <canvas ref={smokeFront} className="fx-canvas" aria-hidden="true" />
    </>
  )
})
