/* sl-rail + sl-railrow —— 分组导航栏(收编 components.css 闲置的 railsw/railrow 单源,
   并取代 settings.html 私有重造的 .snav/.snav-r —— 「组件没有重用」的存量样本) */
import { LitElement, html, css } from 'lit';
import './sl-icon.js';

/**
 * 分组导航栏(双栏页左栏;条目为 sl-railrow 子元素)
 * @slot - sl-railrow 条目
 */
export class SlRail extends LitElement {
  static styles = css`
    :host{position:absolute;top:36px;left:48px;bottom:28px;width:200px;background:var(--bg-base);
      border-right:1px solid var(--sep);padding:10px 8px;display:flex;flex-direction:column;gap:4px;z-index:3}
    slot{display:contents}
  `;
  render(){ return html`<slot></slot>`; }
}
customElements.define('sl-rail', SlRail);

/**
 * 分组导航条目(sl-rail 的子元素)
 * @attr {string} [icon] - 图标名(16px)
 * @attr {boolean} [active] - 激活态(主色弱底 + 主色文字)
 * @slot - 条目文字
 */
export class SlRailrow extends LitElement {
  static properties = { icon: { type: String }, active: { type: Boolean, reflect: true } };
  static styles = css`
    :host{display:flex;align-items:center;gap:9px;height:34px;padding:0 10px;border-radius:8px;
      font-size:13px;color:var(--ink-2)}
    :host([active]){background:var(--c-tint);color:var(--c-primary);font-weight:600}
    slot{display:contents}
  `;
  constructor(){ super(); this.icon = ''; this.active = false; }
  render(){
    return html`${this.icon ? html`<sl-icon name="${this.icon}" size="16"></sl-icon>` : html``}<slot></slot>`;
  }
}
customElements.define('sl-railrow', SlRailrow);
