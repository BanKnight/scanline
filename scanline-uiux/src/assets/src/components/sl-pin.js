/* sl-pin —— 编号圆钉(标注纪律强制件;坐标是页面供给面:内联样式 top/left,
   右/下缘 20px 内不放 pin —— 空白留白规则由 QA 视觉审查守门) */
import { LitElement, html, css } from 'lit';

/**
 * 编号圆钉(22px 圆,编号自动;定位内联样式)
 * @attr {number} n - 编号(与 sl-notes 条目一一对应)
 */
export class SlPin extends LitElement {
  static properties = { n: { type: Number, reflect: true } };
  static styles = css`
    :host{position:absolute;width:22px;height:22px;border-radius:50%;background:var(--c-primary);
      color:var(--c-on-accent);font:600 12px/22px sans-serif;text-align:center;z-index:9;display:block}
  `;
  constructor(){ super(); this.n = 0; }
  render(){ return html`${this.n || ''}`; }
}
customElements.define('sl-pin', SlPin);
