/* sl-tabstrip + sl-wtab —— 窗口标签条(host + 条目组合;条目 icon/dot 二选一 + 文字标签) */
import { LitElement, html, css } from 'lit';
import './sl-icon.js';

/**
 * 窗口标签条(条目为 sl-wtab 子元素;其余工具钮/chip 也走默认插槽)
 * @slot - sl-wtab 条目与工具钮(sl-iconbtn/sl-chip)
 * @csspart tab - 单个标签条目(供页面微调)
 */
export class SlTabstrip extends LitElement {
  static styles = css`
    :host{position:absolute;top:36px;left:48px;right:0;height:38px;display:flex;align-items:center;gap:4px;
      padding:0 8px;border-bottom:1px solid var(--sep);z-index:4}
    slot{display:contents}
  `;
  render(){ return html`<slot></slot>`; }
}
customElements.define('sl-tabstrip', SlTabstrip);

/**
 * 窗口标签条目(sl-tabstrip 的子元素)
 * @attr {boolean} [active] - 激活态(卡底 + 边框 + 阴影)
 * @attr {boolean} [dot] - 品牌绿点前缀(会话型标签)
 * @attr {string} [icon] - 图标前缀(视图型标签,13px)
 * @cssprop {<color>} --sl-wtab-dot - 会话点颜色(默认品牌绿;断线等状态转黄经此重映射)
 * @slot - 标签文字
 */
export class SlWtab extends LitElement {
  static properties = { active: { type: Boolean, reflect: true }, dot: { type: Boolean }, icon: { type: String } };
  static styles = css`
    :host{display:flex;align-items:center;gap:6px;height:27px;padding:0 11px;border-radius:7px;
      font-size:12.5px;color:var(--ink-2)}
    :host([active]){background:var(--bg-card);color:var(--ink-1);border:1px solid var(--sep);
      box-shadow:0 1px 3px color-mix(in srgb,#000 18%,transparent)}
    .sdot{width:7px;height:7px;border-radius:50%;background:var(--sl-wtab-dot,var(--c-brand));flex:none}
    slot{display:contents}
  `;
  constructor(){ super(); this.active = false; this.dot = false; this.icon = ''; }
  render(){
    return html`${this.dot ? html`<span class="sdot"></span>` : html``}
      ${this.icon ? html`<sl-icon name="${this.icon}" size="13"></sl-icon>` : html``}
      <slot></slot>`;
  }
}
customElements.define('sl-wtab', SlWtab);
