import type { ExtendedReading } from "../data/extendedReading";
import { escapeHtml } from "./escape";
import "./extendedReading.css";

export const renderExtendedReading = (cards: readonly ExtendedReading[]): string =>
  cards.map((card) => `
    <article class="extended-reading-card">
      <p class="extended-reading-meta"><time datetime="${escapeHtml(card.date)}">${escapeHtml(card.date)}</time>・${escapeHtml(card.status)}</p>
      <h3>${escapeHtml(card.title)}</h3>
      <p>${escapeHtml(card.summary)}</p>
      <dl class="extended-reading-details">
        <dt>應用情境</dt><dd>${escapeHtml(card.scenario)}</dd>
        <dt>適用限制</dt><dd>${escapeHtml(card.limits)}</dd>
        <dt>後續觀察</dt><dd>${escapeHtml(card.trend)}</dd>
      </dl>
      <details class="extended-reading-check">
        <summary>自我檢核：${escapeHtml(card.question)}</summary>
        <p>${escapeHtml(card.answer)}</p>
      </details>
      <ul class="study-links">${card.sources.filter(({ url }) => /^https:\/\//i.test(url)).map(({ url, title, locator }) => `
        <li><a class="reading-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(title)}</a>
          <span class="extended-reading-locator">${escapeHtml(locator)}</span></li>
      `).join("")}</ul>
    </article>
  `).join("");
