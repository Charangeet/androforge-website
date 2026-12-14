"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from "react";
import { chapters, codexResources } from "./quest-codex.data";
import styles from "./quest-codex.module.css";

export type CodexCriterion = { name: string; weight: number };

const mobileQuery = "(max-width: 767px)";
const submissionChapter = 3;
type Turn = { target: number; progress: number; slope: number };
type PageGesture = { id: number; x: number; y: number; width: number; turn?: Turn };

function subscribeToLayout(notify: () => void) {
  const media = matchMedia(mobileQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

function CodexDecorations() {
  return <div className={styles.decorations} aria-hidden="true">
    <span className={styles.bannerLeft}>✦</span><span className={styles.bannerRight}>✦</span>
    <svg className={styles.books} viewBox="0 0 108 78" shapeRendering="crispEdges">
      <path fill="#223731" d="M1 54h103v22H1z"/><path fill="#d2ae72" d="M10 58h87v13H10z"/><path fill="#47756b" d="M6 52h100v5H6z"/><path fill="#ab762f" d="M77 53h8v23h-8z"/>
      <path fill="#5e2947" d="M8 30h98v22H8z"/><path fill="#dcc18e" d="M16 34h81v12H16z"/><path fill="#a45767" d="M11 28h95v5H11z"/><path fill="#d99946" d="M71 29h7v23h-7z"/>
      <path fill="#38214f" d="M1 7h95v21H1z"/><path fill="#c6a97b" d="M10 10h78v13H10z"/><path fill="#7950a0" d="M5 5h94v5H5z"/><path fill="#e3af50" d="M65 6h8v22h-8z"/>
    </svg>
  </div>;
}

function BookDecorations() {
  return <div className={styles.bookDecorations} aria-hidden="true">
    <span className={styles.lanternLeft}><img src="/about-plaque/lantern-left.webp" alt="" loading="lazy" /></span>
    <span className={styles.lanternRight}><img src="/about-plaque/lantern-right.webp" alt="" loading="lazy" /></span>
    <img className={styles.quill} src="/quest-codex/quill-and-ink.webp" alt="" loading="lazy" />
  </div>;
}

function ScreeningRubric({ rubric }: { rubric: readonly CodexCriterion[] }) {
  const total = rubric.reduce((sum, criterion) => sum + criterion.weight, 0);
  const icons = ["◇", "✦", "⚙", "▦", "◎", "▤", "◆"];
  return <table className={styles.rubric}>
    <thead><tr><th scope="col">Criterion</th><th scope="col">Max points</th></tr></thead>
    <tbody>{rubric.map(({ name, weight }, index) => <tr key={name}>
      <th scope="row"><span className={styles.rubricIcon} aria-hidden="true">{icons[index % icons.length]}</span>{name}</th>
      <td>{weight}</td>
    </tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th><td>{total}</td></tr></tfoot>
  </table>;
}

function CodexPage({ index, rubric, className = "", concealed, style }: {
  index: number; rubric: readonly CodexCriterion[];
  className?: string; concealed?: boolean; style?: CSSProperties;
}) {
  const chapter = chapters[index];
  return <article className={`${styles.page} ${className}`} aria-labelledby={`codex-page-${index}`}
    aria-hidden={concealed || undefined} inert={concealed || undefined} style={style}>
    <h4 id={`codex-page-${index}`}><span aria-hidden="true">{chapter.icon}</span> {chapter.title}</h4>
    {index === 1 ? <ScreeningRubric rubric={rubric} /> : <>
      {"introduction" in chapter && <p>{chapter.introduction}</p>}
      {"subtitle" in chapter && <h5>{chapter.subtitle}</h5>}
      {"rules" in chapter && <ul>{chapter.rules.map(rule => <li key={rule}>{rule}</li>)}</ul>}
      {index === 4 && <p>Open the official PPT template below to preview the slides or download the editable PowerPoint.</p>}
    </>}
  </article>;
}

function CodexResourceBar({ showSubmission }: { showSubmission: () => void }) {
  return <div className={styles.resources} aria-label="Round 1 resources">
    <a href={codexResources.schedule} download><span aria-hidden="true">▦</span> Download event schedule</a>
    <button type="button" className={styles.rulesButton} data-page-turn
      onClick={showSubmission}><span aria-hidden="true">▤</span> View submission rules</button>
    <details className={styles.template}>
      <summary><span aria-hidden="true">▧</span> Official PPT template</summary>
      <div className={styles.templateOptions}>
        <a href={codexResources.presentationTemplate.preview + "#toolbar=0"} target="_blank" rel="noopener">
          Preview template (PDF)<span aria-hidden="true">↗</span>
        </a>
        <a href={codexResources.presentationTemplate.download} download>
          Download PPT<span aria-hidden="true">↓</span>
        </a>
      </div>
    </details>
  </div>;
}

function pageFold(turn: Turn, chapter: number) {
  const { progress, slope } = turn;
  const bend = Math.sin(progress * Math.PI);
  const edge = 100 * (1 - progress);
  const top = edge + bend * slope;
  const bottom = edge - bend * slope;
  const curl = bend * 28;
  const forward = turn.target > chapter;
  const point = (x: number, y: number) => `${forward ? x : 100 - x}% ${y}%`;
  const polygon = (points: number[][]) => `polygon(${points.map(([x, y]) => point(x, y)).join(", ")})`;
  return {
    face: polygon([[0, 0], [top, 0], [edge + bend * 3, 50], [bottom, 100], [0, 100]]),
    reverse: polygon([[top, 0], [edge + bend * 3, 50], [bottom, 100], [bottom - curl, 100], [edge - curl, 50], [top - curl * .7, 0]]),
    edge: forward ? edge : 100 - edge,
    darkness: .46 * bend,
    forward,
  };
}

export function QuestCodex({ rubric }: {
  rubric: readonly CodexCriterion[];
}) {
  const mobile = useSyncExternalStore(subscribeToLayout, () => matchMedia(mobileQuery).matches, () => false);
  const [chapter, setChapter] = useState(0);
  const [turn, setTurn] = useState<Turn | null>(null);
  const book = useRef<HTMLDivElement>(null);
  const sound = useRef<HTMLAudioElement>(null);
  const gesture = useRef<PageGesture | null>(null);
  const animation = useRef(0);
  const step = mobile ? 1 : 2;
  const start = Math.floor(chapter / step) * step;
  const end = Math.min(start + step, chapters.length);
  const fold = turn ? pageFold(turn, chapter) : null;
  const targetStart = turn ? Math.floor(turn.target / step) * step : -step;
  const turningIndex = fold?.forward ? end - 1 : start;

  useEffect(() => () => cancelAnimationFrame(animation.current), []);

  function finishTurn(sheet: Turn, completed: boolean) {
    cancelAnimationFrame(animation.current);
    if (completed && sound.current) {
      sound.current.currentTime = 0;
      sound.current.volume = .42;
      void sound.current.play().catch(() => {});
    }
    const destination = completed ? 1 : 0;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (completed) setChapter(sheet.target);
      setTurn(null);
      animation.current = 0;
      return;
    }
    setTurn(sheet);
    const started = performance.now();
    const duration = 130 + 270 * Math.abs(destination - sheet.progress);
    function tick(now: number) {
      const elapsed = Math.min(1, (now - started) / duration);
      const ease = 1 - (1 - elapsed) ** 3;
      setTurn({ ...sheet, progress: sheet.progress + (destination - sheet.progress) * ease });
      if (elapsed < 1) {
        animation.current = requestAnimationFrame(tick);
      } else {
        if (completed) setChapter(sheet.target);
        setTurn(null);
        animation.current = 0;
      }
    }
    animation.current = requestAnimationFrame(tick);
  }

  function goTo(index: number) {
    if (index < 0 || index >= chapters.length || index === chapter || animation.current || gesture.current) return;
    if (Math.floor(index / step) === Math.floor(chapter / step)) {
      setChapter(index);
      return;
    }
    finishTurn({ target: index, progress: 0, slope: 10 }, true);
  }

  function pickUpPage(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || animation.current) return;
    if ((!mobile || event.pointerType === "mouse") && !(event.target as HTMLElement).closest("[data-page-corner]")) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, width: event.currentTarget.clientWidth / step };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function dragPage(event: PointerEvent<HTMLDivElement>) {
    const held = gesture.current;
    if (!held || held.id !== event.pointerId) return;
    const x = event.clientX - held.x;
    const y = event.clientY - held.y;
    if (!held.turn && (Math.abs(x) < 10 || Math.abs(x) < Math.abs(y) * 1.25)) return;
    const target = held.turn?.target ?? start + (x < 0 ? step : -step);
    if (target < 0 || target >= chapters.length) return;
    const travel = target > chapter ? -x : x;
    held.turn = {
      target,
      progress: Math.max(0, Math.min(.97, travel / (held.width * .84))),
      slope: Math.max(-20, Math.min(20, 10 - y * .13)),
    };
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setTurn(held.turn);
  }

  function releasePage(event: PointerEvent<HTMLDivElement>) {
    const held = gesture.current;
    if (!held || held.id !== event.pointerId) return;
    gesture.current = null;
    if (held.turn) finishTurn(held.turn, event.type === "pointerup" && held.turn.progress >= .26);
  }

  return <section className={styles.section} id="resources" aria-labelledby="codex-heading">
    <h2 id="codex-heading">Round 1 Resources</h2>
    <div className={styles.divider} aria-hidden="true">◆</div>
    <div className={styles.scene} id="rules">
      <div className={styles.lectern} aria-hidden="true" />
      <CodexDecorations />
      <header className={styles.title}>
        <img src="/hotbar/mcl_books_book_written.png" alt="" loading="lazy" />
        <h3>The Quest Codex</h3>
      </header>
      <div className={styles.navigation} data-page-turn>
        <label>Chapter <select value={chapter} onChange={event => goTo(Number(event.target.value))}>
          {chapters.map(({ title }, index) => <option value={index} key={title}>{title}</option>)}
        </select></label>
      </div>
      <div className={styles.book} tabIndex={0} ref={book} aria-label="Quest Codex pages" data-page-turn
        onKeyDown={event => {
          if (event.target !== event.currentTarget || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          goTo(start + (event.key === "ArrowLeft" ? -step : step));
        }}
        onPointerDown={pickUpPage} onPointerMove={dragPage} onPointerUp={releasePage}
        onPointerCancel={releasePage} onLostPointerCapture={releasePage}>
        <div className={`${styles.spread} ${mobile ? styles.mobilePages : styles.desktopPages}`}>
          {chapters.map(({ title }, index) => {
            const visible = index >= start && index < end;
            const revealed = index >= targetStart && index < targetStart + step;
            return <CodexPage key={title} index={index} rubric={rubric}
              concealed={!visible}
              className={`${index % 2 ? styles.rightPage : styles.leftPage} ${visible ? styles.livePage : revealed ? styles.revealedPage : styles.measuringPage}`}
              style={fold && index === turningIndex ? { clipPath: fold.face } : undefined} />;
          })}
          {fold && <div className={`${styles.foldEffect} ${fold.forward ? styles.foldRight : styles.foldLeft}`} aria-hidden="true"
            style={{ "--fold-edge": `${fold.edge}%`, "--shadow-opacity": fold.darkness,
              "--paper-direction": fold.forward ? "90deg" : "270deg" } as CSSProperties}>
            <span className={styles.foldShadow} />
            <span className={styles.foldPaper} style={{ clipPath: fold.reverse }} />
          </div>}
          {!fold && start > 0 && <span className={styles.previousCorner} data-page-corner aria-hidden="true" />}
          {!fold && end < chapters.length && <span className={styles.nextCorner} data-page-corner aria-hidden="true" />}
        </div>
        {!mobile && <span className={styles.spine} aria-hidden="true" />}
        <BookDecorations />
      </div>
      <audio ref={sound} src="/audio/codex-page-turn.wav" preload="none" />
      <nav className={styles.pagination} aria-label="Book pages" data-page-turn>
        <button type="button" onClick={() => goTo(start - step)} disabled={start === 0}>← Previous</button>
        <output aria-live="polite" aria-label="Current pages">{mobile ? start + 1 : `${start + 1}–${end}`} / {chapters.length}</output>
        <button type="button" onClick={() => goTo(start + step)} disabled={end === chapters.length}>Next →</button>
      </nav>
      <CodexResourceBar showSubmission={() => { goTo(submissionChapter); book.current?.focus(); }} />
    </div>
  </section>;
}
