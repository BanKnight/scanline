/* sl-icon —— 统一图标元素:注册表引用,禁手绘散图/emoji(取代页面 <svg data-symbol>) */
import { LitElement, html, css } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import { ICONS } from '../icons/registry.js';

/**
 * 统一图标(注册表引用;24 网格圆头描边,currentColor 随主题)
 * @attr {string} name - 注册表符号名(见 assets/src/icons/registry.js)
 * @attr {number} [size=20] - 像素边长;小于 14 自动细描边 1.6
 */
export class SlIcon extends LitElement {
  static properties = { name: { type: String, reflect: true }, size: { type: Number, reflect: true } };
  static styles = css`:host{display:inline-block;line-height:0}`;
  constructor(){ super(); this.name = ''; this.size = 20; }
  render(){
    const size = this.size ?? 20;
    const body = ICONS[this.name];
    if (!body) console.warn(`[sl-icon] 未知符号:${this.name}`);
    return html`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor"
      stroke-width="${size < 14 ? 1.6 : 2}" stroke-linecap="round" stroke-linejoin="round">${unsafeSVG(body ?? '')}</svg>`;
  }
}
customElements.define('sl-icon', SlIcon);
