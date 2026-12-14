"use client";

/*
 * Перехід «панель з назвою сторінки» (порт Osmo page-name wipe на Next.js App Router замість Barba).
 *
 * Leave: панель виїжджає знизу й накриває екран (0.8 с), з'являється «[ Назва ]»,
 *        поточна сторінка ([data-page-shift]) їде вгору на 15vh. Після накриття — router.push.
 * Enter: з 1.25 с від кліку (і коли нова сторінка вже відрендерилась) панель іде далі вгору (1 с),
 *        нова сторінка піднімається з +15vh.
 * Назад/вперед у браузері — той самий перехід: popstate перехоплюємо до Next (capture),
 *        після накриття — router.replace на адресу, куди вже перейшла історія; прокрутка сторінки,
 *        з якої йшли, відновлюється. prefers-reduced-motion — без анімації.
 */

import gsap from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { getLenis } from "@/components/inner/SmoothScroll";
import { pageName } from "@/lib/pageNames";
import styles from "./PageTransition.module.css";

const ENTER_AT = 1250; // мс від кліку до початку відкриття (час прочитати назву)
const TIMEOUT = 7000;  // запобіжник, якщо нова сторінка так і не прийшла

let go: ((href: string) => boolean) | null = null;
/** Перейти з анімацією з коду (не з <a>). false — якщо перехід недоступний, тоді викликайте router.push самі. */
export const transitionTo = (href: string) => (go ? go(href) : false);

// Прокрутка сторінок, з яких пішли, — щоб «назад» повертав на те саме місце
const SCROLL_KEY = (path: string) => `sm:scroll:${path}`;
const saveScroll = () => {
  try { sessionStorage.setItem(SCROLL_KEY(location.pathname), String(Math.round(scrollY))); } catch {}
};
const savedScroll = (path: string) => {
  try { return Number(sessionStorage.getItem(SCROLL_KEY(path))) || 0; } catch { return 0; }
};

const shiftEls = () => Array.from(document.querySelectorAll<HTMLElement>("[data-page-shift]"));

export default function PageTransition() {
  const router = useRouter();
  const pathname = usePathname();
  const panelRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const state = useRef({ busy: false, target: "", dest: "", restore: false, enterAt: 0, timer: 0 });
  const shownRef = useRef(pathname); // сторінка, яка зараз на екрані (location під час popstate вже нова)

  // реєстрація ease, перехоплення кліків по внутрішніх посиланнях
  useEffect(() => {
    gsap.registerPlugin(CustomEase, ScrollTrigger);
    CustomEase.create("osmo", "0.625, 0.05, 0, 1");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const panel = panelRef.current!;
    const label = labelRef.current!;
    const s = state.current;

    let leaveTl: gsap.core.Timeline | null = null;
    let leaveRaf1 = 0;
    let leaveRaf2 = 0;

    const reset = () => {
      clearTimeout(s.timer);
      cancelAnimationFrame(leaveRaf1);
      cancelAnimationFrame(leaveRaf2);
      leaveTl?.kill();
      leaveTl = null;
      gsap.set(panel, { autoAlpha: 0, yPercent: 0 });
      gsap.set(label, { autoAlpha: 0 });
      for (const el of shiftEls()) {
        el.style.transition = "";
        el.style.translate = "";
        el.style.filter = "";
      }
      gsap.set(shiftEls(), { clearProps: "transform" });
      s.busy = false;
      getLenis()?.start();
    };

    /** Накрити екран панеллю і після цього перейти: push (клік) або replace (назад/вперед у браузері) */
    const leave = (url: URL, mode: "push" | "replace") => {
      const dest = url.pathname + url.search + url.hash;
      s.busy = true;
      s.target = url.pathname;
      s.dest = dest;
      s.restore = mode === "replace";
      s.enterAt = performance.now() + ENTER_AT;
      s.timer = window.setTimeout(reset, TIMEOUT);
      router.prefetch(dest);
      textRef.current!.textContent = pageName(url.pathname);
      getLenis()?.stop();

      // Заморозити поточний вигляд сторінки (напр. розмиття й зсув від hover на «назад»):
      // інакше після кліку hover злітає й сторінка встигає «відіграти» назад до рівного стану.
      for (const el of shiftEls()) {
        const cs = getComputedStyle(el);
        el.style.transition = "none";
        el.style.translate = cs.translate;
        el.style.filter = cs.filter;
      }

      // iOS Safari знімає превʼю попередньої сторінки для свайпу «назад» саме в момент history.pushState.
      // Якщо викликати router.push на 0.8 с (коли екран уже накритий чорною панеллю нової сторінки),
      // при свайпі назад Safari покаже цю чорну панель замість реальної попередньої сторінки.
      // Тому при кліку записуємо новий URL у нативну історію ДО появи шторки (поки видно чисту сторінку),
      // чекаємо 2 кадри, щоб WebKit зафіксував скріншот, а на 0.8 с робимо router.replace.
      let pushed = false;
      if (mode === "push") {
        try {
          History.prototype.pushState.call(history, history.state, "", dest);
          pushed = true;
        } catch {}
      }

      const startAnim = () => {
        if (!s.busy) return;
        leaveTl = gsap.timeline()
          .set(panel, { autoAlpha: 1, yPercent: 0 }, 0)
          .to(panel, { yPercent: -100, duration: 0.8, ease: "osmo" }, 0)
          .fromTo(label, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, ease: "osmo" }, 0.2)
          .fromTo(shiftEls(), { y: 0 }, { y: "-15vh", duration: 0.8, ease: "osmo" }, 0)
          .call(() => {
            leaveTl = null;
            if (pushed || mode === "replace") router.replace(s.dest, { scroll: false });
            else router.push(s.dest);
          }, [], 0.8);
      };

      if (pushed) {
        leaveRaf1 = requestAnimationFrame(() => {
          leaveRaf2 = requestAnimationFrame(startAnim);
        });
      } else {
        startAnim();
      }
    };

    go = (href) => {
      const url = new URL(href, location.href);
      if (url.origin !== location.origin) return false;
      if (s.busy) return true;
      if (url.pathname === location.pathname) return false;
      saveScroll();
      if (reduce.matches) { router.push(url.pathname + url.search + url.hash); return true; }
      leave(url, "push");
      return true;
    };

    // Свайп «назад / вперед» від краю в iOS Safari вже візуально показує попередню сторінку:
    // якщо перехопити popstate і запустити шторку — попередня сторінка (напр. рубрикатор) зʼявиться двічі.
    // Ловимо і стандартний прапорець e.hasUAVisualTransition (Safari 18+ / Chrome 126+),
    // і дотик біля краю екрана, який ОС перехопила жестом (для старіших iOS Safari).
    let edgeStart = 0;
    let edgeSwipeAt = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) { edgeStart = 0; return; }
      const x = e.touches[0].clientX;
      if (x <= 45 || x >= innerWidth - 45) {
        edgeStart = performance.now();
      } else {
        edgeStart = 0;
        edgeSwipeAt = 0;
      }
    };
    const onTouchCancel = () => {
      if (edgeStart && performance.now() - edgeStart < 2000) edgeSwipeAt = performance.now();
      edgeStart = 0;
    };
    const onTouchEnd = () => {
      edgeStart = 0;
    };

    // Назад / вперед у браузері: історія вже на новій адресі, але Next ще не перемалював —
    // зупиняємо його обробник і робимо перехід самі (replace — не плодимо записів в історії).
    const onPop = (e: PopStateEvent) => {
      const url = new URL(location.href);
      const from = shownRef.current;
      if (reduce.matches) return;
      if (url.pathname === from) {
        if (s.busy) reset(); // повернулися «назад» ще до завершення підняття шторки
        return; // лише хеш / та сама сторінка — як завжди
      }
      if (url.pathname.startsWith("/admin") || from.startsWith("/admin")) return;

      const now = performance.now();
      const hasVisual = Boolean((e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition);
      const isEdgeSwipe =
        hasVisual ||
        (edgeSwipeAt > 0 && now - edgeSwipeAt < 4000) ||
        (edgeStart > 0 && now - edgeStart < 4000);
      edgeStart = 0;
      edgeSwipeAt = 0;
      if (isEdgeSwipe) {
        try { sessionStorage.setItem(SCROLL_KEY(from), String(Math.round(scrollY))); } catch {}
        if (s.busy) reset();
        return; // Safari вже виконав візуальний перехід свайпом — не показуємо шторку вдруге
      }

      if (s.busy) {
        // ще накриваємо — просто змінюємо, куди йти; вже відкриваємо — нехай Next робить сам
        if (s.target !== from) { e.stopImmediatePropagation(); s.target = url.pathname; s.dest = url.pathname + url.search + url.hash; s.restore = true; textRef.current!.textContent = pageName(url.pathname); }
        return;
      }
      e.stopImmediatePropagation();
      try { sessionStorage.setItem(SCROLL_KEY(from), String(Math.round(scrollY))); } catch {}
      leave(url, "replace");
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || "noTransition" in a.dataset) return;
      const url = new URL(a.href);
      if (url.origin !== location.origin) return;
      if (s.busy) { e.preventDefault(); return; }
      if (url.pathname === location.pathname) return;
      // Адмінка — без анімації переходу (і вхід туди, і вихід звідти)
      if (url.pathname.startsWith("/admin") || location.pathname.startsWith("/admin")) return;
      e.preventDefault(); // next/link бачить defaultPrevented і сам не навігує
      go!(url.href);
    };

    window.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop, true);
    window.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    window.addEventListener("touchcancel", onTouchCancel, { capture: true, passive: true });
    window.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop, true);
      window.removeEventListener("touchstart", onTouchStart, true);
      window.removeEventListener("touchcancel", onTouchCancel, true);
      window.removeEventListener("touchend", onTouchEnd, true);
      go = null;
      reset();
    };
  }, [router]);

  // нова сторінка відрендерилась → відкриття
  useEffect(() => {
    shownRef.current = pathname;
    const s = state.current;
    if (!s.busy || pathname !== s.target) return;
    const panel = panelRef.current!;
    const label = labelRef.current!;
    let raf = 0;

    const delay = Math.max(0, s.enterAt - performance.now());
    const t = window.setTimeout(() => {
      raf = requestAnimationFrame(() => {
        // клік — на початок сторінки; назад/вперед — туди, де були
        const y = s.restore ? savedScroll(pathname) : 0;
        window.scrollTo(0, y);
        const lenis = getLenis();
        lenis?.resize();
        lenis?.scrollTo(y, { immediate: true, force: true });

        gsap.timeline({
          onComplete: () => {
            clearTimeout(s.timer);
            gsap.set(panel, { autoAlpha: 0, yPercent: 0 });
            s.busy = false;
            getLenis()?.start();
            ScrollTrigger.refresh();
          },
        })
          .to(panel, { yPercent: -200, duration: 1, ease: "osmo" }, 0)
          .to(label, { autoAlpha: 0, duration: 0.4, ease: "osmo" }, 0.1)
          .from(shiftEls(), { y: "15vh", duration: 1, ease: "osmo", clearProps: "transform" }, 0);
      });
    }, delay);

    return () => { clearTimeout(t); cancelAnimationFrame(raf); };
  }, [pathname]);

  return (
    <div className={styles.wrap} aria-hidden="true">
      <div ref={panelRef} className={styles.panel}>
        <span ref={labelRef} className={styles.label}>
          <span ref={textRef} />
        </span>
      </div>
    </div>
  );
}
