/** 注入到 X 页面的只有这几条；标记和卡片的样式都在各自的 Shadow DOM 里 */
export const PAGE_CSS = `
[data-xaf="hide"]{display:none!important}
[data-xaf="fold"]>:not([data-xaf-ui]){display:none!important}
[data-xaf-ui]{display:inline-block;vertical-align:middle}
[data-xaf-ui="bar"],[data-xaf-ui="panel"]{display:block;width:100%}
`;
const FONT = `font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans","Microsoft YaHei","Yu Gothic UI",sans-serif;`;
const COLORS = `
:host{--fg:#0f1419;--dim:#536471;--line:#cfd9de;--bg:#fff;--soft:#f7f9f9;--ai:#c4242d;--suspected_ai:#b3262e;--mixed:#7040c4;--human:#0b7a4b;--unknown:#536471;--accent:#0f73b8}
:host([data-dark]){--fg:#e7e9ea;--dim:#8b98a5;--line:#38444d;--bg:#000;--soft:#16181c;--ai:#ff7a80;--suspected_ai:#ff9a9e;--mixed:#b794f6;--human:#4cc38a;--unknown:#8b98a5;--accent:#4db5f9}
*{box-sizing:border-box}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
button:focus-visible,a:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.c-ai{color:var(--ai)}.c-suspected_ai{color:var(--suspected_ai)}.c-mixed{color:var(--mixed)}.c-human{color:var(--human)}
.c-unknown,.c-non_artist,.c-reposter{color:var(--unknown)}`;
export const BADGE_CSS = `${COLORS}
:host{${FONT}margin-inline-start:6px;line-height:1}
.b{border:1px solid currentColor;border-radius:4px;padding:2px 5px;font-size:11px;font-weight:600;line-height:1.1;white-space:nowrap}
.tier{color:var(--accent)}
.wait{color:var(--dim);border-style:dashed;display:inline-flex;align-items:center;gap:4px}
.dot{width:7px;height:7px;border-radius:50%;border:1.5px solid currentColor;border-right-color:transparent;animation:r .9s linear infinite}
@keyframes r{to{transform:rotate(1turn)}}
.deep{display:inline-flex;flex-direction:column;gap:2px;color:var(--accent);min-width:104px;font-variant-numeric:tabular-nums}.b.deep:hover{background:none}
.track{height:3px;border-radius:2px;background:var(--line);overflow:hidden}.fill{display:block;height:100%;background:var(--accent);transition:width .25s linear}.b.wait:hover{background:none}
@media (prefers-reduced-motion:reduce){.dot{animation-duration:4s}.fill{transition:none}}
.b:hover{background:color-mix(in srgb,currentColor 12%,transparent)}`;
export const BAR_CSS = `${COLORS}
:host{${FONT}}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:10px 16px;font-size:13px;line-height:1.5;color:var(--dim);border-bottom:1px solid var(--line)}
.t{flex:1 1 200px;min-width:0;overflow-wrap:anywhere}.t b{font-weight:600}
.bar button{color:var(--accent);font-weight:600}.bar button:hover{text-decoration:underline}
.fold{flex-wrap:nowrap;gap:12px;padding:5px 16px;font-size:12px;line-height:1.4;background:var(--soft)}.fold button{flex:none}
.bar.fold .t{flex:1 1 auto;color:var(--dim);font-weight:400;text-align:start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.bar.fold .danger{color:var(--ai)}
.fixed{position:fixed;inset:auto 0 0;z-index:2147483000;background:var(--bg);color:var(--fg);border-top:1px solid var(--line);border-bottom:0}`;
const BODY = `
.bars{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:4px 10px;margin-bottom:10px;color:var(--dim)}
.bars b{min-width:24px;text-align:end;color:var(--fg);font-weight:600;font-variant-numeric:tabular-nums}
.track{height:8px;border-radius:4px;background:var(--line);overflow:hidden}.fill{display:block;height:100%}
.s-ai{background:#d13438}.s-human{background:#1a7f4b}
.sec{padding:12px 16px;border-top:1px solid var(--line)}.sec:first-child{border-top:0}
.head{display:flex;align-items:baseline;gap:8px}.head strong{font-size:15px}.head span{color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
ul{margin:6px 0 0;padding:0;list-style:none}li{padding-inline-start:12px;position:relative}li::before{content:"";position:absolute;inset-inline-start:0;top:.62em;width:5px;height:5px;border-radius:50%;background:currentColor}
li span{color:var(--fg)}
dl{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;margin:0}dt{color:var(--dim)}dd{margin:0;text-align:end;font-variant-numeric:tabular-nums}
.sec .tier{color:var(--accent)}
.note{color:var(--dim);font-size:12px;margin:6px 0 0}.note:empty{display:none}
.head em{font-style:normal;font-size:12px;font-weight:600;flex:none}
.clip{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.sec>.more{margin-top:6px;color:var(--accent);font-size:12px;font-weight:600}
.acts{display:flex;flex-wrap:wrap;gap:8px}.acts button,.acts select{border:1px solid var(--line);border-radius:16px;padding:5px 12px;font:600 12px/1.3 inherit;font-family:inherit;color:var(--fg);background:var(--bg)}
.acts button:hover:not(:disabled){background:var(--soft)}.acts button:disabled{opacity:.5;cursor:default}`;
export const CARD_CSS = `${COLORS}
:host{all:initial;${FONT}}
.card{position:fixed;z-index:2147483000;width:340px;max-width:calc(100vw - 16px);max-height:min(560px,calc(100vh - 16px));display:flex;flex-direction:column;overflow:hidden;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 24px rgb(0 0 0/.22);font-size:13px;line-height:1.5}
${BODY}
.body{overflow:auto;min-height:0}.body .sec:first-child{border-top:0}
.drag{display:flex;align-items:center;justify-content:space-between;padding:6px 8px 6px 16px;border-bottom:1px solid var(--line);color:var(--dim);font-size:12px;cursor:grab;user-select:none;touch-action:none;flex:none}
.drag:active{cursor:grabbing}.drag button{width:24px;height:24px;border-radius:50%;font-size:16px;line-height:1}.drag button:hover{background:var(--soft);color:var(--fg)}`;
export const PANEL_CSS = `${COLORS}
:host{${FONT}margin:6px 0;cursor:auto}
.plain{color:var(--dim);font-size:12px;line-height:1.5;overflow-wrap:anywhere}
${BODY}`;
export const CHIP_CSS = `${COLORS}
:host{${FONT}margin-inline-start:8px;min-width:0;line-height:1}
.go{margin-inline-start:6px;border:1px solid var(--accent);border-radius:4px;padding:2px 5px;font-size:11px;font-weight:600;line-height:1.1;color:var(--accent);white-space:nowrap;vertical-align:middle}.go:hover{background:color-mix(in srgb,var(--accent) 12%,transparent)}.go:disabled{opacity:.5}
.chip{vertical-align:middle;display:inline-flex;align-items:center;gap:6px;max-width:min(340px,48vw);text-align:start}
.chip b{flex:none;border-radius:4px;padding:3px 6px;font-size:11px;font-weight:600;line-height:1.1;white-space:nowrap;font-variant-numeric:tabular-nums}
.f-ai{background:#d13438;color:#fff}.f-human{background:#1a7f4b;color:#fff}
.f-suspected_ai,.f-mixed{background:color-mix(in srgb,currentColor 16%,var(--bg))}.f-suspected_ai{color:var(--suspected_ai)}.f-mixed{color:var(--mixed)}
.f-unknown,.f-non_artist,.f-reposter{background:color-mix(in srgb,var(--line) 60%,var(--bg));color:var(--fg)}
.chip i{flex:none;font-style:normal;font-size:11px;color:var(--fg);font-variant-numeric:tabular-nums}
.chip em{flex:none;font-style:normal;font-size:11px;font-weight:600;color:var(--accent)}
.chip>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dim);font-size:12px;line-height:1.4}
.chip:hover>span{color:var(--fg);text-decoration:underline}`;
