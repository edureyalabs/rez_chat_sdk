/** The chat's look. Everything is a CSS variable on the host, so a site restyles it without touching the markup:
 *  --rz-accent, --rz-accent-fg, --rz-bg, --rz-fg, --rz-muted, --rz-border, --rz-soft, --rz-user-bg, --rz-user-fg, --rz-radius, --rz-font, --rz-height. */
export const CSS = `
:host{all:initial;display:block;--rz-accent:#047857;--rz-accent-fg:#fff;--rz-bg:#fff;--rz-fg:#111827;--rz-muted:#6b7280;--rz-border:#e5e7eb;--rz-soft:#f6f7f9;--rz-user-bg:#111827;--rz-user-fg:#fff;--rz-radius:14px;--rz-font:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;--rz-height:100%;}
:host([data-scheme="dark"]){--rz-bg:#0f1115;--rz-fg:#e5e7eb;--rz-muted:#9ca3af;--rz-border:#262a33;--rz-soft:#171a21;--rz-user-bg:#e5e7eb;--rz-user-fg:#111827;}
@media (prefers-color-scheme:dark){:host([data-scheme="auto"]){--rz-bg:#0f1115;--rz-fg:#e5e7eb;--rz-muted:#9ca3af;--rz-border:#262a33;--rz-soft:#171a21;--rz-user-bg:#e5e7eb;--rz-user-fg:#111827;}}
*{box-sizing:border-box}
[hidden]{display:none!important}
.rz{display:flex;flex-direction:column;height:var(--rz-height);min-height:320px;background:var(--rz-bg);color:var(--rz-fg);font:15px/1.5 var(--rz-font);border:1px solid var(--rz-border);border-radius:var(--rz-radius);overflow:hidden;position:relative}
.rz-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--rz-border)}
.rz-titles{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.25}
.rz-title{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rz-grow{flex:1}
.rz-subtitle{font-size:12px;color:var(--rz-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rz-avatar{width:32px;height:32px;border-radius:50%;object-fit:cover;flex:none;background:#fff;border:1px solid var(--rz-border)}
.rz-avatar-big{width:72px;height:72px;margin-bottom:8px}
button{font:inherit;color:inherit;cursor:pointer}
.rz-btn{background:transparent;border:1px solid var(--rz-border);border-radius:999px;padding:4px 12px;font-size:13px}
.rz-btn:hover{background:var(--rz-soft)}
.rz-btn:focus-visible,.rz-send:focus-visible,textarea:focus-visible,.rz-row:focus-visible{outline:2px solid var(--rz-accent);outline-offset:2px}
.rz-log{flex:1;overflow-y:auto;padding:14px 12px;display:flex;flex-direction:column;gap:12px;scroll-behavior:smooth}
.rz-empty{margin:auto;text-align:center;color:var(--rz-muted);max-width:34ch;display:flex;flex-direction:column;align-items:center}
.rz-empty strong{color:var(--rz-fg);font-size:16px}.rz-empty p{margin:.4em 0 0}.rz-hint{font-size:13px}
.rz-msg{display:flex;flex-direction:column;max-width:100%}
.rz-user{align-items:flex-end}.rz-assistant{align-items:flex-start}
.rz-bubble{max-width:min(46rem,92%);min-width:0;border-radius:var(--rz-radius);padding:9px 13px;overflow-wrap:anywhere}
.rz-user .rz-bubble{background:var(--rz-user-bg);color:var(--rz-user-fg);white-space:pre-wrap;border-bottom-right-radius:4px}
.rz-assistant .rz-bubble{background:var(--rz-soft);border:1px solid var(--rz-border);border-bottom-left-radius:4px;display:flex;flex-direction:column;gap:10px;width:fit-content}
.rz-failed .rz-bubble{opacity:.7}
.rz-text>*:first-child{margin-top:0}.rz-text>*:last-child{margin-bottom:0}
.rz-text p{margin:.5em 0}.rz-text ul,.rz-text ol{margin:.5em 0;padding-left:1.4em}.rz-text li{margin:.15em 0}
.rz-text h3,.rz-text h4,.rz-text h5,.rz-text h6{margin:.8em 0 .3em;font-size:1em;line-height:1.3}
.rz-text a{color:var(--rz-accent);text-decoration:underline}
.rz-text code{font:.9em ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:rgba(127,127,127,.18);padding:.1em .35em;border-radius:4px}
.rz-text pre{margin:.6em 0;padding:10px 12px;background:rgba(127,127,127,.14);border-radius:8px;overflow-x:auto}.rz-text pre code{background:none;padding:0}
.rz-text blockquote{margin:.6em 0;padding:.1em .9em;border-left:3px solid var(--rz-border);color:var(--rz-muted)}
.rz-text hr{border:0;border-top:1px solid var(--rz-border);margin:.8em 0}
.rz-table{overflow-x:auto;max-width:100%;margin:.6em 0;-webkit-overflow-scrolling:touch}
/* A table keeps its natural width and scrolls sideways in its wrapper. The bubble's overflow-wrap:anywhere must not reach the cells: it would let the table shrink to any width and break words in the middle instead. */
.rz-text table{border-collapse:collapse;font-size:.93em;width:max-content;min-width:100%;overflow-wrap:normal;word-break:normal}
.rz-text th,.rz-text td{border:1px solid var(--rz-border);padding:5px 9px;text-align:left;vertical-align:top;overflow-wrap:normal}.rz-text th{background:rgba(127,127,127,.12);white-space:nowrap}
.rz-text td{max-width:24rem}
.rz-images{list-style:none;margin:0;padding:0}
.rz-images a{display:block;line-height:0;border-radius:10px;overflow:hidden;border:1px solid var(--rz-border);background:var(--rz-bg);cursor:zoom-in}
.rz-images a:focus-visible{outline:2px solid var(--rz-accent);outline-offset:2px}
.rz-images img{display:block;max-width:100%;object-fit:contain}
.rz-one a{display:inline-block;max-width:100%}.rz-one img{width:auto;height:auto;max-height:340px}
.rz-many{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.rz-many img{width:100%;height:150px;background:var(--rz-soft)}
.rz-page{margin:0;border:1px solid var(--rz-border);border-radius:10px;overflow:hidden;background:#fff;width:min(46rem,100%)}
.rz-page figcaption{display:flex;align-items:center;gap:8px;padding:5px 10px;font-size:12px;font-weight:600;color:var(--rz-muted);background:var(--rz-soft);border-bottom:1px solid var(--rz-border)}
.rz-cap{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rz-expand{flex:none;border:1px solid var(--rz-border);background:var(--rz-bg);color:var(--rz-fg);border-radius:999px;padding:1px 10px;font-size:12px;font-weight:500}.rz-expand:hover{background:var(--rz-soft)}.rz-expand:focus-visible{outline:2px solid var(--rz-accent);outline-offset:2px}
.rz-frame{display:block;width:100%;border:0;background:#fff}
.rz-note{margin:0;padding:8px 10px;font-size:13px;color:var(--rz-muted)}
.rz-files{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.rz-files a{display:inline-flex;align-items:center;gap:8px;max-width:100%;padding:6px 10px;border:1px solid var(--rz-border);border-radius:8px;background:var(--rz-bg);color:var(--rz-fg);text-decoration:none;font-size:14px}
.rz-files a:hover{background:var(--rz-soft)}.rz-files a::before{content:"\\1F4CE"}
.rz-file-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}.rz-file-size{color:var(--rz-muted);font-size:12px;flex:none}
.rz-status{padding:0 14px 6px;font-size:13px;color:var(--rz-muted);min-height:1.4em}
.rz-dots{display:inline-flex;gap:3px;margin-left:6px;vertical-align:middle}.rz-dots i{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.4;animation:rz-b 1.2s infinite}.rz-dots i:nth-child(2){animation-delay:.15s}.rz-dots i:nth-child(3){animation-delay:.3s}
@keyframes rz-b{0%,60%,100%{opacity:.25}30%{opacity:1}}@media (prefers-reduced-motion:reduce){.rz-dots i{animation:none}.rz-log{scroll-behavior:auto}}
.rz-error{margin:0 12px 8px;padding:8px 12px;border-radius:10px;background:rgba(220,38,38,.1);border:1px solid rgba(220,38,38,.35);font-size:14px;display:flex;gap:10px;align-items:center}.rz-error span{flex:1}
.rz-form{display:flex;gap:8px;align-items:flex-end;padding:10px 12px;border-top:1px solid var(--rz-border)}
textarea{flex:1;resize:none;max-height:160px;min-height:40px;border:1px solid var(--rz-border);border-radius:12px;padding:9px 12px;font:inherit;color:inherit;background:var(--rz-bg)}
.rz-send{border:0;border-radius:12px;background:var(--rz-accent);color:var(--rz-accent-fg);padding:0 16px;height:40px;font-weight:600}.rz-send[disabled]{opacity:.5;cursor:default}
.rz-panel{position:absolute;inset:0;background:var(--rz-bg);display:flex;flex-direction:column;z-index:2}
.rz-list{flex:1;overflow-y:auto;list-style:none;margin:0;padding:6px}
.rz-row{display:block;width:100%;text-align:left;background:transparent;border:0;border-radius:10px;padding:9px 10px}.rz-row:hover{background:var(--rz-soft)}
.rz-row b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rz-row small{color:var(--rz-muted)}
.rz-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;
