import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import './loadingScreen.css'

const WORDS = ['UFS Super Admin', 'Live FRO Stations', 'Donor Pipelines', 'UCS Team Chat', 'UFS Super Admin']
const STEP_HEIGHT = 52

export default function LoadingScreen({ offline = false }) {
  const rootRef = useRef(null)
  const [supportOpen, setSupportOpen] = useState(false)

  const canvasRef = useRef(null)
  const stageRef = useRef(null)
  const overlayRef = useRef(null)
  const overlayTextRef = useRef(null)
  const scoreRef = useRef(null)
  const bestRef = useRef(null)
  const jumpBtnRef = useRef(null)

  /* ── Entrance + kinetic typography + live dot ── */
  useEffect(() => {
    const root = rootRef.current
    if (!root) return undefined
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined

    const ctx = gsap.context(() => {
      gsap.from('.ucl-stagger', {
        y: 16,
        opacity: 0,
        duration: 0.55,
        stagger: 0.1,
        ease: 'power2.out',
      })

      gsap.to('.ucl-pulse-dot', {
        scale: 1.45,
        opacity: 0.45,
        duration: 0.85,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      })

      const wordTl = gsap.timeline({ repeat: -1 })
      for (let step = 1; step <= WORDS.length - 1; step += 1) {
        wordTl.to('.ucl-word-track', {
          y: -step * STEP_HEIGHT,
          duration: 0.65,
          ease: 'back.out(1.4)',
          delay: 1.15,
        })
      }
      wordTl.set('.ucl-word-track', { y: 0 })
    }, root)

    return () => ctx.revert()
  }, [])

  /* ── Station Runner mini-game ── */
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !canvas.getContext) return undefined
    const ctx = canvas.getContext('2d')
    const W = canvas.width
    const H = canvas.height
    const GROUND_Y = 164

    let state = 'idle'
    let score = 0
    let best = 0
    let speed = 4.2
    let frame = 0
    let rafId = null

    const player = { x: 72, y: GROUND_Y - 30, w: 30, h: 30, vy: 0, grounded: true }
    let obstacles = [{ x: 320, w: 20, h: 30 }]
    let packets = [
      { x: 220, y: GROUND_Y - 56, r: 7, collected: false },
      { x: 455, y: GROUND_Y - 68, r: 7, collected: false },
    ]
    let particles = []

    const formatScore = (n) => String(Math.floor(n)).padStart(3, '0')

    const setOverlay = (hidden, text) => {
      if (overlayRef.current) overlayRef.current.style.display = hidden ? 'none' : 'flex'
      if (text && overlayTextRef.current) overlayTextRef.current.textContent = text
    }

    function resetGame() {
      score = 0
      speed = 4.2
      frame = 0
      player.y = GROUND_Y - player.h
      player.vy = 0
      player.grounded = true
      obstacles = [{ x: W + 40, w: 18, h: 28 }]
      packets = [{ x: W + 190, y: GROUND_Y - 58, r: 7, collected: false }]
      particles = []
      if (scoreRef.current) scoreRef.current.textContent = '000'
    }

    function loop() {
      if (state === 'playing') update()
      draw()
      if (state === 'playing' || particles.length > 0) {
        rafId = requestAnimationFrame(loop)
      } else {
        rafId = null
      }
    }

    function triggerJump() {
      if (state === 'idle' || state === 'over') {
        resetGame()
        state = 'playing'
        setOverlay(true)
        if (!rafId) rafId = requestAnimationFrame(loop)
      }
      if (state === 'playing' && player.grounded) {
        player.vy = -10.2
        player.grounded = false
      }
    }

    function spawnBurst(x, y, color) {
      for (let i = 0; i < 6; i += 1) {
        particles.push({
          x,
          y,
          vx: (Math.random() - 0.5) * 3.6,
          vy: (Math.random() - 0.5) * 3.6,
          life: 18,
          color,
        })
      }
    }

    function update() {
      frame += 1
      score += 0.15
      speed = Math.min(7.8, 4.2 + score * 0.008)
      if (scoreRef.current) scoreRef.current.textContent = formatScore(score)

      player.vy += 0.56
      player.y += player.vy
      if (player.y >= GROUND_Y - player.h) {
        player.y = GROUND_Y - player.h
        player.vy = 0
        player.grounded = true
      }

      obstacles.forEach((obs) => { obs.x -= speed })
      if (obstacles.length && obstacles[0].x + obstacles[0].w < -20) obstacles.shift()
      const lastObs = obstacles[obstacles.length - 1]
      if (!lastObs || W - lastObs.x > 190 + Math.random() * 140) {
        const tall = Math.random() > 0.55
        obstacles.push({
          x: W + 30 + Math.random() * 60,
          w: tall ? 18 : 22,
          h: tall ? 34 : 24,
        })
      }

      packets.forEach((pkt) => {
        pkt.x -= speed
        if (!pkt.collected) {
          const dx = (player.x + player.w / 2) - pkt.x
          const dy = (player.y + player.h / 2) - pkt.y
          if (Math.hypot(dx, dy) < 22) {
            pkt.collected = true
            score += 15
            spawnBurst(pkt.x, pkt.y, '#0284C7')
          }
        }
      })
      if (packets.length && packets[0].x < -20) packets.shift()
      const lastPkt = packets[packets.length - 1]
      if (!lastPkt || W - lastPkt.x > 260) {
        packets.push({
          x: W + 80 + Math.random() * 110,
          y: GROUND_Y - (48 + Math.random() * 34),
          r: 7,
          collected: false,
        })
      }

      particles = particles.filter((p) => {
        p.x += p.vx
        p.y += p.vy
        p.life -= 1
        return p.life > 0
      })

      for (const obs of obstacles) {
        const pad = 4
        if (
          player.x + player.w - pad > obs.x &&
          player.x + pad < obs.x + obs.w &&
          player.y + player.h - pad > GROUND_Y - obs.h
        ) {
          state = 'over'
          best = Math.max(best, Math.floor(score))
          if (bestRef.current) bestRef.current.textContent = formatScore(best)
          setOverlay(false, 'Crashed! Tap or Press Space to Retry')
          spawnBurst(player.x + player.w / 2, player.y + player.h / 2, '#DC2626')
          break
        }
      }
    }

    function draw() {
      ctx.clearRect(0, 0, W, H)

      const skyGrad = ctx.createLinearGradient(0, 0, 0, GROUND_Y)
      skyGrad.addColorStop(0, '#F8FAFC')
      skyGrad.addColorStop(1, '#EFF6FF')
      ctx.fillStyle = skyGrad
      ctx.fillRect(0, 0, W, GROUND_Y)

      ctx.fillStyle = '#F1F5F9'
      ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y)

      const skylineShift = (frame * speed * 0.18) % 180
      ctx.fillStyle = '#DBEAFE'
      const towers = [
        { x: 24, w: 32, h: 42 }, { x: 64, w: 22, h: 28 }, { x: 118, w: 40, h: 54 },
        { x: 204, w: 28, h: 36 }, { x: 268, w: 36, h: 48 }, { x: 342, w: 24, h: 30 },
        { x: 406, w: 44, h: 58 }, { x: 488, w: 30, h: 40 },
      ]
      for (let repeat = -1; repeat <= 1; repeat += 1) {
        towers.forEach((t) => {
          const tx = t.x - skylineShift + repeat * 540
          if (tx + t.w > 0 && tx < W) {
            ctx.beginPath()
            ctx.roundRect(tx, GROUND_Y - t.h, t.w, t.h, [4, 4, 0, 0])
            ctx.fill()
          }
        })
      }

      const cloudShift = (frame * speed * 0.1) % W
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      ;[[95, 42, 46], [290, 28, 56], [470, 48, 42]].forEach(([cx, cy, cw]) => {
        const x = ((cx - cloudShift + W) % W)
        ctx.beginPath()
        ctx.roundRect(x, cy, cw, 12, 6)
        ctx.fill()
      })

      ctx.strokeStyle = '#2563EB'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, GROUND_Y)
      ctx.lineTo(W, GROUND_Y)
      ctx.stroke()

      ctx.fillStyle = '#BFDBFE'
      const offset = (frame * speed) % 36
      for (let tx = -offset; tx < W; tx += 36) {
        ctx.beginPath()
        ctx.roundRect(tx, GROUND_Y + 12, 14, 3, 1.5)
        ctx.fill()
      }

      packets.forEach((pkt) => {
        if (pkt.collected) return
        const bob = Math.sin((frame * 0.1) + pkt.x * 0.05) * 2.5
        const py = pkt.y + bob
        ctx.fillStyle = 'rgba(2, 132, 199, 0.14)'
        ctx.beginPath()
        ctx.arc(pkt.x, py, pkt.r + 6, 0, Math.PI * 2)
        ctx.fill()

        ctx.save()
        ctx.translate(pkt.x, py)
        ctx.rotate(Math.PI / 4)
        ctx.fillStyle = '#0284C7'
        ctx.beginPath()
        ctx.roundRect(-pkt.r, -pkt.r, pkt.r * 2, pkt.r * 2, 2)
        ctx.fill()
        ctx.fillStyle = '#E0F2FE'
        ctx.fillRect(-2.5, -2.5, 5, 5)
        ctx.restore()
      })

      obstacles.forEach((obs) => {
        const oy = GROUND_Y - obs.h
        ctx.fillStyle = '#0F172A'
        ctx.beginPath()
        ctx.roundRect(obs.x, oy, obs.w, obs.h, 5)
        ctx.fill()
        ctx.fillStyle = '#F59E0B'
        ctx.beginPath()
        ctx.roundRect(obs.x + 4, oy + 5, obs.w - 8, 3.5, 1.5)
        ctx.fill()
        ctx.fillStyle = '#334155'
        ctx.fillRect(obs.x + 4, oy + 12, obs.w - 8, 2)
      })

      const heightRatio = Math.max(0.35, 1 - (GROUND_Y - (player.y + player.h)) / 100)
      ctx.fillStyle = 'rgba(29, 78, 216, 0.14)'
      ctx.beginPath()
      ctx.ellipse(player.x + player.w / 2, GROUND_Y + 5, 14 * heightRatio, 3 * heightRatio, 0, 0, Math.PI * 2)
      ctx.fill()

      ctx.strokeStyle = '#1D4ED8'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(player.x + 12, player.y)
      ctx.lineTo(player.x + 12, player.y - 6)
      ctx.stroke()
      ctx.fillStyle = '#0284C7'
      ctx.beginPath()
      ctx.arc(player.x + 12, player.y - 7, 2.5, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = '#1D4ED8'
      ctx.beginPath()
      ctx.roundRect(player.x, player.y, player.w, player.h - 4, 8)
      ctx.fill()

      ctx.fillStyle = '#FFFFFF'
      ctx.beginPath()
      ctx.roundRect(player.x + 14, player.y + 7, 11, 7, 3)
      ctx.fill()
      ctx.fillStyle = '#38BDF8'
      ctx.beginPath()
      ctx.arc(player.x + 21, player.y + 10.5, 2, 0, Math.PI * 2)
      ctx.fill()

      const stride = player.grounded ? Math.sin(frame * 0.45) * 3 : 2
      ctx.fillStyle = '#1E40AF'
      ctx.beginPath()
      ctx.roundRect(player.x + 6 + stride, player.y + player.h - 5, 6, 5, 2)
      ctx.roundRect(player.x + 17 - stride, player.y + player.h - 5, 6, 5, 2)
      ctx.fill()

      particles.forEach((p) => {
        ctx.fillStyle = p.color
        ctx.globalAlpha = Math.max(0, p.life / 18)
        ctx.beginPath()
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2)
        ctx.fill()
      })
      ctx.globalAlpha = 1
    }

    draw()

    const stage = stageRef.current
    const jumpBtn = jumpBtnRef.current
    const onStageClick = () => triggerJump()
    const onJumpClick = (e) => { e.stopPropagation(); triggerJump() }
    const onKeyDown = (e) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        const tag = String(e.target?.tagName || '').toLowerCase()
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return
        e.preventDefault()
        triggerJump()
      }
    }
    if (stage) stage.addEventListener('click', onStageClick)
    if (jumpBtn) jumpBtn.addEventListener('click', onJumpClick)
    window.addEventListener('keydown', onKeyDown)

    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      if (stage) stage.removeEventListener('click', onStageClick)
      if (jumpBtn) jumpBtn.removeEventListener('click', onJumpClick)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  return (
    <div ref={rootRef} className="ucs-loading">
      <div className="ucl-shell">
        {/* Top Header */}
        <header className="ucl-header">
          <div className="ucl-brand">
            <div className="ucl-logo">UCS</div>
            <div>
              <div className="ucl-brand-name">UFS Admin</div>
              <div className="ucl-brand-sub">CRM &amp; Operations</div>
            </div>
          </div>
          <div className="ucl-status-pill">
            <span className="ucl-pulse-dot" aria-hidden="true" />
            <span>{offline ? 'Waiting for network' : 'Connecting workspace'}</span>
          </div>
        </header>

        {/* Ambient glow */}
        <div className="ucl-glow" aria-hidden="true" />

        {/* Loader */}
        <main className="ucl-main">
          <section className="ucl-stage" aria-label="Loading workspace">
            <div className="ucl-stagger ucl-eyebrow">
              <span className="material-symbols-outlined" aria-hidden="true">sync</span>
              <span>{offline ? 'Reconnecting' : 'Syncing Live Telemetry'}</span>
            </div>

            <div className="ucl-stagger ucl-headline-wrap">
              <h1 className="ucl-heading">
                <span>Preparing your</span>
                <span className="ucl-word-slot">
                  <span className="ucl-word-track">
                    {WORDS.map((word, i) => (
                      <span key={`${word}-${i}`} className="ucl-word-item">{word}</span>
                    ))}
                  </span>
                </span>
              </h1>
              <p className="ucl-sub">
                {offline
                  ? 'No internet connection or server unreachable. Retrying automatically…'
                  : 'Bringing live FRO metrics, tickets, and UCS Chat online.'}
              </p>
            </div>

            {/* Station Runner mini-game */}
            <div className="ucl-stagger ucl-game-card">
              <div className="ucl-game-head">
                <div className="ucl-game-title-wrap">
                  <div className="ucl-game-icon">
                    <span className="material-symbols-outlined" aria-hidden="true">sports_esports</span>
                  </div>
                  <span className="ucl-game-title">Station Runner</span>
                  <span className="ucl-game-badge">Arcade</span>
                </div>
                <div className="ucl-game-stats">
                  <span className="ucl-game-best">BEST <strong ref={bestRef}>000</strong></span>
                  <span className="ucl-game-score">SCORE <strong ref={scoreRef}>000</strong></span>
                </div>
              </div>

              <div
                ref={stageRef}
                className="ucl-game-stage"
                role="application"
                aria-label="Station Runner mini-game. Press Space or click to jump."
              >
                <canvas ref={canvasRef} width={576} height={208} className="ucl-game-canvas" />
                <div ref={overlayRef} className="ucl-game-overlay">
                  <div className="ucl-game-hint">
                    <span className="material-symbols-outlined" aria-hidden="true">space_bar</span>
                    <span ref={overlayTextRef}>Press Space or Tap to Play</span>
                  </div>
                </div>
              </div>

              <div className="ucl-game-foot">
                <span className="ucl-game-foot-text">Jump over firewall blocks &amp; grab sky-blue data packets</span>
                <button ref={jumpBtnRef} type="button" className="ucl-jump-btn">
                  <span className="material-symbols-outlined" aria-hidden="true">arrow_upward</span>
                  <span>Jump</span>
                </button>
              </div>
            </div>

            {/* Status chips */}
            <div className="ucl-stagger ucl-chips">
              <span className="ucl-chip is-primary">
                <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                <span>Auth Verified</span>
              </span>
              <span className="ucl-chip">
                <span className="material-symbols-outlined is-tertiary" aria-hidden="true">hub</span>
                <span>24 Stations</span>
              </span>
              <span className="ucl-chip">
                <span className="material-symbols-outlined is-primary" aria-hidden="true">forum</span>
                <span>UCS Chat</span>
              </span>
            </div>
          </section>
        </main>

        {/* Footer */}
        <footer className="ucl-footer">
          <span className="ucl-footer-ver">UCS CRM · v2.4</span>
          <span className="ucl-footer-note">Secured workspace session</span>
        </footer>

        {/* Support chat FAB */}
        <div className="ucl-support">
          {supportOpen && (
            <div className="ucl-support-pop" role="dialog" aria-label="Sign-in help">
              <div className="ucl-support-pop-head">
                <span>Need help signing in?</span>
                <button type="button" onClick={() => setSupportOpen(false)} aria-label="Close help">
                  <span className="material-symbols-outlined" aria-hidden="true">close</span>
                </button>
              </div>
              <p>If loading takes longer than 15 seconds, contact Super Admin or check your station network.</p>
            </div>
          )}
          <button
            type="button"
            className="ucl-support-fab"
            aria-label="Open support chat"
            onClick={() => setSupportOpen((v) => !v)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">chat_bubble_outline</span>
          </button>
        </div>
      </div>
    </div>
  )
}
