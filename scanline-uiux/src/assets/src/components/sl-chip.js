/* sl-chip —— 语义 chip(收编 .chip:24 高 r12,11.5 字;恒深面上经 --sl-chip-* 重映射) */
import { LitElement, html, css } from 'lit';

/**
 * 语义 chip(收编 .chip;文字走默认插槽,主题定制色由页面内联于 host)
 * @cssprop {<color>} --sl-chip-bg - 底色(默认 var(--fill-input);恒深面 remap)
 * @cssprop {<color>} --sl-chip-ink - 文字色(默认 var(--ink-2);恒深面 remap)
 */
export class SlChip extends LitElement {
  static styles = css`
    :host{height:24px;padding:0 9px;border-radius:var(--r-chip);font-size:11.5px;display:inline-flex;
      align-items:center;gap:4px;background:var(--sl-chip-bg,var(--fill-input));color:var(--sl-chip-ink,var(--ink-2));
      white-space:nowrap;box-sizing:border-box}
    slot{display:contents}
  `;
  render(){ return html`<slot></slot>`; }
}
customElements.define('sl-chip', SlChip);
