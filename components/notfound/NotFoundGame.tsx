"use client";

/*
 * 404 — міні-гра «рогатка» (за мотивами Osmo 404 Minigame, переписана під React і монохром сайту).
 * Тягни ручку внизу → відпусти → ракета летить з інерцією й збиває цілі:
 * цифри «404», підпис, перемикач теми й мух. Що менше мух лишилось — то швидше літають решта
 * (кожна зі своєю швидкістю). Збив усе — екран з часом і «Ещё раз».
 */

import gsap from "gsap";
import { Draggable } from "gsap/Draggable";
import { InertiaPlugin } from "gsap/InertiaPlugin";
import { Physics2DPlugin } from "gsap/Physics2DPlugin";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "./NotFoundGame.module.css";

const CONFIG = {
  dragToVelocityRatio: 0.01,
  inertiaResistance: 20,
  pullReset: { duration: 0.8, ease: "elastic.out(1,0.5)" },
  rocketFadeOut: 0.5,
  maxSpeed: 2000,
  flyMinDuration: 1.4,
  flyMaxDuration: 2.6,
  flyRotateDuration: 0.9,
  flies: 8,
  /** Швидкість мухи: множник тривалості перельоту (менше — швидше), у кожної свій */
  flySpeed: [0.75, 1.3] as const,
  /** Остання муха літає в стільки разів швидше за повну зграю */
  lastFlyBoost: 5.5,
};

/** Цілі поза грою (фіксований перемикач теми) */
const OUTSIDE_TARGETS = "[data-theme-toggle]";

type Status = "ready" | "running" | "finished";

export default function NotFoundGame() {
  const rootRef = useRef<HTMLElement>(null);
  const pullRef = useRef<HTMLDivElement>(null);
  const rocketRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const resetRef = useRef<() => void>(() => {});
  const [status, setStatus] = useState<Status>("ready");
  const [time, setTime] = useState("0.00");
  const [score, setScore] = useState({ hit: 0, total: 0 });

  useEffect(() => {
    gsap.registerPlugin(Draggable, InertiaPlugin, Physics2DPlugin);
    const root = rootRef.current!;
    const pull = pullRef.current!;
    const rocket = rocketRef.current!;
    const line = lineRef.current!;
    const flies = Array.from(root.querySelectorAll<HTMLElement>("[data-fly]"));

    const outside = () => Array.from(document.querySelectorAll<HTMLElement>(OUTSIDE_TARGETS));
    const targets = () =>
      [...root.querySelectorAll<HTMLElement>("[data-target]"), ...outside()].filter((el) => {
        if (getComputedStyle(el).display === "none") return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
    let all = targets();
    const hit = new Set<HTMLElement>();
    const flyTweens = new Map<HTMLElement, gsap.core.Tween>();
    const flySpeed = new Map<HTMLElement, number>();
    // 1 — уся зграя жива; що менше мух — то помітніше прискорюються, остання в lastFlyBoost разів швидша
    const aliveFlies = () => flies.filter((f) => !hit.has(f)).length;
    const pace = (alive: number) => {
      if (flies.length < 2) return 1;
      const k = Math.max(0, (alive - 1) / (flies.length - 1));
      const min = 1 / CONFIG.lastFlyBoost;
      return min + (1 - min) * Math.pow(k, 1.35);
    };
    let rocketTween: gsap.core.Tween | null = null;
    let flying = false;
    let startTime = 0;
    let rect = root.getBoundingClientRect();
    let origin = { x: 0, y: 0 };
    let dragStart = { x: 0, y: 0 };
    let draggedEnough = false;

    // ---------- конфеті ----------
    const confetti = (x: number, y: number) => {
      const n = gsap.utils.random(10, 20, 1);
      for (let i = 0; i < n; i++) {
        const dot = document.createElement("div");
        dot.className = styles.dot;
        dot.style.background = gsap.utils.random(["var(--ink)", "var(--grey)", "var(--mute)"]);
        root.appendChild(dot);
        gsap.set(dot, { left: x, top: y, scale: 0 });
        gsap
          .timeline({ onComplete: () => dot.remove() })
          .to(dot, { scale: gsap.utils.random(0.3, 1), duration: 0.3, ease: "power3.out" })
          .to(
            dot,
            {
              duration: 2,
              physics2D: { velocity: gsap.utils.random(500, 1000), angle: gsap.utils.random(0, 360), gravity: 500 },
              autoAlpha: 0,
              ease: "none",
            },
            "<",
          );
      }
    };

    // ---------- мухи ----------
    const moveFly = (fly: HTMLElement) => {
      const maxX = Math.max(0, rect.width - fly.offsetWidth);
      const maxY = Math.max(0, rect.height - fly.offsetHeight);
      const cur = fly.getBoundingClientRect();
      const curX = cur.left - rect.left;
      const curY = cur.top - rect.top;
      const diag = Math.hypot(rect.width, rect.height) || 1;
      const alive = aliveFlies();

      // Коли мух лишилося мало — уникаємо коротких кроків на місці, щоб остання муха шустро літала по всьому екрану
      const minDist = alive <= 2 ? diag * 0.28 : diag * 0.14;
      let nx = gsap.utils.random(0, maxX);
      let ny = gsap.utils.random(0, maxY);
      let dist = Math.hypot(nx - curX, ny - curY);
      for (let i = 0; i < 4 && dist < minDist; i++) {
        const cx = gsap.utils.random(0, maxX);
        const cy = gsap.utils.random(0, maxY);
        const cd = Math.hypot(cx - curX, cy - curY);
        if (cd > dist) { nx = cx; ny = cy; dist = cd; }
      }

      const angle = (Math.atan2(ny - curY, nx - curX) * 180) / Math.PI + 90;
      const rawSpeed = flySpeed.get(fly) ?? 1;
      // На останніх 1–2 мухах прибираємо індивідуальне «гальмування», щоб фінальна муха завжди була дуже швидкою
      const indSpeed = alive === 1 ? Math.min(rawSpeed, 0.85) : alive === 2 ? Math.min(rawSpeed, 1.0) : rawSpeed;
      const mobileScale = rect.width < 768 ? 0.78 : 1;
      const distScale = Math.min(1.25, Math.max(0.55, dist / (diag * 0.45)));
      const k = indSpeed * pace(alive) * mobileScale;
      const dur = Math.max(0.22, gsap.utils.random(CONFIG.flyMinDuration, CONFIG.flyMaxDuration) * k * distScale);
      gsap.to(fly, {
        rotation: angle,
        duration: Math.max(0.14, CONFIG.flyRotateDuration * Math.min(1, k * 1.4)),
        ease: "elastic.out(1,0.75)",
        overwrite: "auto",
      });
      flyTweens.set(
        fly,
        gsap.to(fly, {
          left: nx,
          top: ny,
          duration: dur,
          ease: alive <= 2 ? "sine.inOut" : "power1.inOut",
          onComplete: () => moveFly(fly),
        }),
      );
    };

    const reset = () => {
      hit.clear();
      all = targets();
      all.forEach((el) => gsap.set(el, { clearProps: "opacity,scale,pointerEvents" }));
      startTime = 0;
      setStatus("ready");
      setTime("0.00");
      setScore({ hit: 0, total: all.length });
      rocketTween?.kill();
      flying = false;
      gsap.set([pull, rocket, line], { clearProps: "all" });
      gsap.set(rocket, { opacity: 0 });
      rect = root.getBoundingClientRect();
      flies.forEach((fly) => {
        flyTweens.get(fly)?.kill();
        flySpeed.set(fly, gsap.utils.random(CONFIG.flySpeed[0], CONFIG.flySpeed[1]));
        gsap.set(fly, {
          left: gsap.utils.random(0, rect.width - fly.offsetWidth),
          top: gsap.utils.random(0, rect.height - fly.offsetHeight),
          rotation: 0,
        });
        moveFly(fly);
      });
    };
    resetRef.current = reset;
    reset();

    const overlap = (a: DOMRect, b: DOMRect) => !(b.left > a.right || b.right < a.left || b.top > a.bottom || b.bottom < a.top);

    const explode = (el: HTMLElement, r: DOMRect) => {
      gsap.to(el, { scale: 0.95, opacity: 0.1, duration: 0.2, pointerEvents: "none" });
      confetti(r.left + r.width / 2 - rect.left, r.top + r.height / 2 - rect.top);
    };

    const onRocketUpdate = () => {
      const r = rocket.getBoundingClientRect();
      if (r.right < rect.left || r.left > rect.right || r.bottom < rect.top || r.top > rect.bottom) {
        rocketTween?.kill();
        flying = false;
        gsap.set(rocket, { opacity: 0 });
        return;
      }
      for (const t of all) {
        if (hit.has(t)) continue;
        const tr = t.getBoundingClientRect();
        if (overlap(r, tr)) {
          hit.add(t);
          flyTweens.get(t)?.kill();
          explode(t, tr);
          // збили муху — решта лякаються й одразу летять далі, вже швидше
          if (flies.includes(t)) {
            for (const f of flies) {
              if (hit.has(f)) continue;
              flyTweens.get(f)?.kill();
              moveFly(f);
            }
          }
          setScore({ hit: hit.size, total: all.length });
          if (hit.size === all.length) {
            setTime(((Date.now() - startTime) / 1000).toFixed(2));
            setStatus("finished");
          }
          break;
        }
      }
    };

    // ---------- рогатка ----------
    const [drag] = Draggable.create(pull, {
      type: "x,y",
      bounds: root,
      onPress() {
        if (flying) return this.endDrag();
        if (!startTime) {
          startTime = Date.now();
          setStatus("running");
        }
        rocketTween?.kill();
        gsap.set(rocket, { clearProps: "all", opacity: 0 });
        rect = root.getBoundingClientRect();
        draggedEnough = false;
        const rb = rocket.getBoundingClientRect();
        origin = { x: rb.left + rb.width / 2 - rect.left, y: rb.top + rb.height / 2 - rect.top };
        Object.assign(line.style, { left: `${origin.x}px`, top: `${origin.y}px`, width: "0px", transform: "rotate(0deg)", opacity: "0" });
        const pr = pull.getBoundingClientRect();
        dragStart = { x: pr.left + pr.width / 2, y: pr.top + pr.height / 2 };
        pull.classList.add(styles.pulling);
      },
      onDrag() {
        const pr = pull.getBoundingClientRect();
        const dx = pr.left + pr.width / 2 - rect.left - origin.x;
        const dy = pr.top + pr.height / 2 - rect.top - origin.y;
        const len = Math.hypot(dx, dy);
        if (len >= 24) draggedEnough = true;
        const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
        Object.assign(line.style, { width: `${len}px`, transform: `rotate(${ang}deg)`, opacity: "1" });
        gsap.set(pull, { rotation: ang - 90 });
      },
      onRelease() {
        pull.classList.remove(styles.pulling);
        gsap.to(line, { opacity: 0, duration: 0.2 });
        if (!draggedEnough || flying) {
          gsap.to(pull, { x: 0, y: 0, rotation: 0, ...CONFIG.pullReset });
          return;
        }
        const pr = pull.getBoundingClientRect();
        const avg = (rect.width + rect.height) / 2;
        const k = CONFIG.dragToVelocityRatio * avg;
        let vx = (dragStart.x - (pr.left + pr.width / 2)) * k;
        let vy = (dragStart.y - (pr.top + pr.height / 2)) * k;
        const speed = Math.hypot(vx, vy);
        if (speed > CONFIG.maxSpeed) {
          vx *= CONFIG.maxSpeed / speed;
          vy *= CONFIG.maxSpeed / speed;
        }
        gsap.set(rocket, { rotation: (Math.atan2(vy, vx) * 180) / Math.PI + 90, x: 0, y: 0, opacity: 1 });
        gsap.to(pull, { x: 0, y: 0, rotation: 0, ...CONFIG.pullReset });
        flying = true;
        rocketTween = gsap.to(rocket, {
          inertia: { x: { velocity: vx }, y: { velocity: vy }, resistance: CONFIG.inertiaResistance },
          onUpdate: onRocketUpdate,
          onComplete: () => {
            flying = false;
            gsap.to(rocket, { opacity: 0, duration: CONFIG.rocketFadeOut });
          },
        });
      },
    });

    const onResize = () => { rect = root.getBoundingClientRect(); };
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      drag.kill();
      rocketTween?.kill();
      flyTweens.forEach((t) => t.kill());
      gsap.killTweensOf(flies);
      // перемикач теми живе поза сторінкою — повернути йому вигляд
      outside().forEach((el) => {
        gsap.killTweensOf(el);
        gsap.set(el, { clearProps: "opacity,scale,pointerEvents" });
      });
      root.querySelectorAll(`.${styles.dot}`).forEach((d) => d.remove());
    };
  }, []);

  return (
    <section ref={rootRef} className={styles.game} data-status={status}>
      <div className={styles.center}>
        <p className={styles.eyebrow} data-target>
          Страница не найдена
        </p>
        <h1 className={styles.h1} aria-label="Ошибка 404 — страница не найдена">
          <span data-target aria-hidden="true">4</span>
          <span data-target aria-hidden="true">0</span>
          <span data-target aria-hidden="true">4</span>
        </h1>
      </div>

      <div ref={lineRef} className={styles.line} aria-hidden="true" />

      <div className={styles.controls}>
        <div ref={pullRef} className={styles.pull} aria-hidden="true">
          <span className={styles.knob}>
            <svg width="44" height="44" viewBox="0 0 44 44">
              <circle cx="22" cy="22" r="12" />
              <circle cx="22" cy="22" r="2.25" className={styles.knobDot} />
              <path d="M22 2v12M22 30v12M2 22h12M30 22h12" />
            </svg>
          </span>
        </div>
        <div ref={rocketRef} className={styles.rocket} aria-hidden="true">
          <svg viewBox="0 0 40 72" width="100%">
            <path className={styles.fill} d="M20 2c8 6 12 16 12 28v20H8V30C8 18 12 8 20 2Z" />
            <path className={styles.stroke} d="M20 2c8 6 12 16 12 28v20H8V30C8 18 12 8 20 2Z" />
            <circle className={styles.stroke} cx="20" cy="26" r="5" />
            <path className={styles.ink} d="M8 38 1 50v6l7-4ZM32 38l7 12v6l-7-4Z" />
            <path className={styles.ink} d="M13 52h14l-3 8h-8Z" />
            <path className={styles.flame} d="M16 62h8l-4 9Z" />
          </svg>
        </div>
      </div>

      {Array.from({ length: CONFIG.flies }, (_, i) => (
        <div key={i} className={styles.fly} data-fly data-target aria-hidden="true">
          <svg viewBox="0 0 40 40" width="100%">
            <ellipse className={styles.wing} cx="12" cy="15" rx="9" ry="6" transform="rotate(-30 12 15)" />
            <ellipse className={styles.wing} cx="28" cy="15" rx="9" ry="6" transform="rotate(30 28 15)" />
            <ellipse className={styles.ink} cx="20" cy="24" rx="7" ry="10" />
            <circle className={styles.ink} cx="20" cy="12" r="5" />
          </svg>
        </div>
      ))}

      <p className={styles.counter} aria-live="polite">
        {status === "ready" ? "Потяни мишень вниз и отпусти" : `Цели: ${score.hit} / ${score.total}`}
      </p>

      <div className={styles.score} role="dialog" aria-hidden={status !== "finished"} aria-label="Результат">
        <div className={styles.scoreBox}>
          <span className={styles.scoreNum}>404 / 404</span>
          <h2 className={styles.scoreTitle}>Все цели поражены!</h2>
          <p className={styles.scoreText}>
            Это заняло <b>{time}</b> сек.
          </p>
          <div className={styles.scoreActions}>
            <button type="button" className={styles.btn} onClick={() => resetRef.current()}>
              Ещё раз
            </button>
            <Link href="/" className={`${styles.btn} ${styles.btnGhost}`}>
              В меню
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
