/* sl-statusbar —— 窗口状态栏(28 高;内容各页不同,走默认插槽;内部结构封闭) */
import { LitElement, html, css } from 'lit';

/**
 * 窗口状态栏(内容走默认插槽;grow 占位用页面 .grow)
 * @slot - 状态栏内容(文本 span / .grow 占位)
 */
export class SlStatusbar extends LitElement {
  static styles = css`
    :host{position:absolute;left:0;right:0;bottom:0;height:28px;display:flex;align-items:center;gap:14px;
      padding:0 12px;background:var(--bg-elevated);border-top:1px solid var(--sep);
      font-size:11.5px;color:var(--ink-2);z-index:4}
    slot{display:contents}
  `;
  render(){ return html`<slot></slot>`; }
}
customElements.define('sl-statusbar', SlStatusbar);
