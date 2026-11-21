/* sl-notes —— 编号说明面板(标注纪律强制件;条目 li 自动编号(①②③…),
   页面只写纯文本 —— 编号漂移此根治) */
import { LitElement, html, css } from 'lit';

/**
 * 编号说明面板(标题 + 自动编号条目;条目为默认插槽中的 li 纯文本)
 * @attr {string} title - 面板标题
 * @attr {boolean} [wide] - 宽幅(1240px;桌面页面用)
 * @slot - li 条目(纯文本;编号自动,不手写 ①)
 */
export class SlNotes extends LitElement {
  static properties = { title: { type: String }, wide: { type: Boolean, reflect: true } };
  static styles = css`
    :host{width:390px;margin:16px auto 0;padding:12px 16px;background:var(--bg-card);
      border:1px solid var(--sep);border-radius:12px;font-size:13px;color:var(--ink-2);
      box-sizing:border-box;display:block}
    :host([wide]){width:1240px}
    h4{margin:0 0 8px;font-size:13.5px;color:var(--ink-1)}
    ol{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px;counter-reset:item}
    slot{display:contents}
    ::slotted(li){display:flex;gap:8px;counter-increment:item}
    ::slotted(li)::before{content:counter(item,circled-decimal);color:var(--c-primary);font-weight:600;flex:none}
  `;
  constructor(){ super(); this.title = ''; this.wide = false; }
  render(){ return html`<h4>${this.title}</h4><ol><slot></slot></ol>`; }
}
customElements.define('sl-notes', SlNotes);
