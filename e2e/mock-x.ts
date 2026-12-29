import type { BrowserContext } from '@playwright/test';
import { newTweet, newUser, oldTweet, oldUser, timeline, userList } from '../test/fixtures/x';

const id = (n: number) => String(1800000000000000000n + BigInt(n));
export type Ui = 'new' | 'old';
type Item = { id: string; handle: string; social?: boolean; quote?: { id: string; handle: string } };

/** 合成时间线：1 自述 AI，2 反 AI 声明，3 单条被 X 标记，4 转推 AI 作者，5 引用 AI 作者，6 无图 */
export function scene(ui: Ui) {
  const user = ui === 'new' ? newUser : oldUser, tweet = ui === 'new' ? newTweet : oldTweet;
  const ai = user({ id: '101', handle: 'synth_ai', bio: 'AIイラストを投稿しています' });
  const human = user({ id: '102', handle: 'synth_human', bio: 'イラストを描いています。AI学習禁止 skeb.jp/@example' });
  const plain = user({ id: '103', handle: 'synth_plain', bio: 'こんにちは' });
  const t1 = tweet({ id: id(1), user: ai });
  const body = timeline(t1, tweet({ id: id(2), user: human }), tweet({ id: id(3), user: plain, ai: 'UserDeclared' }),
    tweet({ id: id(5), user: plain, text: 'RT', rt: tweet({ id: id(4), user: ai }) }), tweet({ id: id(6), user: plain, quote: t1 }), tweet({ id: id(7), user: ai, photos: 0 }), tweet({ id: id(8), user: plain, text: '新作 #AIイラスト' }));
  const items: Item[] = [
    { id: id(1), handle: 'synth_ai' }, { id: id(2), handle: 'synth_human' }, { id: id(3), handle: 'synth_plain' }, { id: id(4), handle: 'synth_ai', social: true },
    { id: id(6), handle: 'synth_plain', quote: { id: id(1), handle: 'synth_ai' } }, { id: id(7), handle: 'synth_ai' }, { id: id(8), handle: 'synth_plain' },
  ];
  return { body, items };
}
/** 旧版界面的层级：@id 单独套在竖排容器里，外面才是横排 */
const ROW = 'display:flex;flex-direction:row;min-width:0;flex-shrink:1', COL = 'display:flex;flex-direction:column;min-width:0;flex-shrink:1';
const row = (ui: Ui, t: Item) => ui === 'new'
  ? `<li><div role="article" data-href="/${t.handle}/status/${t.id}">${t.social ? '<a id="r-social">某人 已转帖</a>' : ''}<div id="r${t.id}-author"><a href="/${t.handle}">${t.handle}</a></div><p>正文</p>${t.quote ? `<div data-slot="emb" data-href="/${t.quote.handle}/status/${t.quote.id}">引用</div>` : ''}</div></li>`
  : `<div data-testid="cellInnerDiv"><article data-testid="tweet">${t.social ? '<span data-testid="socialContext">某人 已转帖</span>' : ''}<div data-testid="User-Name" style="${ROW};align-items:baseline"><div style="${COL}"><div style="${COL}"><a href="/${t.handle}">${t.handle} name</a></div></div><div style="${ROW}"><div style="${ROW};align-items:baseline"><div style="${COL}"><a href="/${t.handle}"><div dir="ltr"><span>@${t.handle}</span></div></a></div><div dir="ltr">·</div><div style="${ROW}"><a href="/${t.handle}/status/${t.id}"><time>1h</time></a></div></div></div></div><p>正文</p>${t.quote ? `<div role="link"><div data-testid="User-Name"><span>@${t.quote.handle}</span></div>引用</div>` : ''}</article></div>`;

/** 新版详情页：主推文是没有 role 和 data-href 的 article，操作栏后面还有回复框 */
const focal = (t: Item) => `<article style="display:flex;flex-direction:column"><div style="display:flex;flex-direction:column"><div class="head" style="display:flex">
<div style="display:flex;flex:1;min-width:0"><a href="/${t.handle}"><img alt="" width="40" height="40"></a><div style="display:flex;flex-direction:column;min-width:0"><span style="display:flex"><a href="/${t.handle}">${t.handle} name</a></span><span class="id" style="display:flex"><a href="/${t.handle}"><span>@${t.handle}</span></a></span></div></div><div><button>…</button></div></div>
<p class="text">正文</p><a href="/${t.handle}/status/${t.id}">10:45 AM</a><div role="group"><button>like</button></div><form>回复</form></div></article>`;
/** 主页头部，按 2026-12-28 实测的层级 */
const profile = (handle: string) => `<div id="profile" style="display:flex;flex-direction:column"><div style="display:flex;flex-direction:column"><div style="display:flex;flex-direction:column"><span><h1 dir="auto">${handle} name</h1></span><span class="id" style="display:flex"><span dir="ltr">@${handle}</span></span></div></div><div class="bio" dir="auto">简介文字</div><div>关注 10</div></div>`;

export async function mockX(ctx: BrowserContext, ui: Ui, o: { ssr?: boolean; dark?: boolean } = {}) {
  const { body, items } = scene(ui);
  const requests: string[] = [];
  const api = ui === 'new' ? 'https://api.x.com/graphql/h/HomeTimeline' : 'https://x.com/i/api/graphql/h/HomeTimeline';
  const ssr = `self.$R=self.$R||{};self.$R.tsr=[];$R.tsr.push({kind:0,requestId:1,name:'HomeTimeline',key:'h{}'});$R.tsr.push({kind:1,requestId:1,key:'h{}',result:{kind:0,value:${JSON.stringify(JSON.stringify(body)).replace(/</g, '\\u003c')}}});`;
  const load = ui === 'new' ? `fetch('${api}',{method:'POST',body:'{}'}).then(r=>r.json())` : `new Promise(ok=>{const x=new XMLHttpRequest();x.open('GET','${api}');x.onload=()=>ok(JSON.parse(x.responseText));x.send()})`;
  const html = `<!doctype html><html><head><title>mock</title></head><body style="background:${o.dark ? '#000;color:#fff' : '#fff'};margin:0;font:15px sans-serif"><nav><a href="/tester" aria-label="Profile" data-testid="AppTabBar_Profile_Link">me</a></nav><main style="width:600px"><div id="top"></div><ul id="tl"></ul></main>
<script>${o.ssr ? ssr : ''}
const rows=${JSON.stringify(items.map((t) => row(ui, t)))};window.show=()=>{const f=/status\\/(\\d+)/.exec(location.pathname);const u=/^\\/(synth_\\w+)$/.exec(location.pathname);document.getElementById('top').innerHTML=u?${JSON.stringify(Object.fromEntries([...new Set(items.map((t) => t.handle))].map((x) => [x, profile(x)])))}[u[1]]:'';document.getElementById('tl').innerHTML=(f?${JSON.stringify(Object.fromEntries(items.map((t) => [t.id, focal(t)])))}[f[1]]:'')+rows.slice(f?1:0).join('')};
window.rebuild=()=>{for(const a of document.querySelectorAll('article,[role=article]')){const c=a.cloneNode(true);c.querySelectorAll('[data-xaf-ui]').forEach(n=>n.remove());a.replaceChildren(...c.childNodes)}};
${o.ssr ? 'window.ok=true;show()' : `${load}.then(j=>{window.ok=!!j.data;show()})`}</script></body></html>`;
  await ctx.route(/^https:\/\/(?:[\w-]+\.)?(?:x|twitter|twimg)\.com\//, (r) => {
    const url = r.request().url();
    requests.push(url);
    if (url.includes('/followingQuery')) return r.fulfill({ json: userList(newUser({ id: '103', handle: 'synth_plain', bio: 'こんにちは' })), headers: { 'access-control-allow-origin': '*' } });
    // 几位没有 AI 迹象的画师，各 4 张图
    if (url.includes('/artistsQuery')) {
      const art = (uid: number, handle: string, bio: string, likes: number, media: number) => [0, 1, 2, 3].map((i) => newTweet({ id: id(uid * 10 + i), user: newUser({ id: String(uid), handle, bio, media }), text: '新作 #イラスト', likes }));
      return r.fulfill({ json: timeline(...art(201, 'synth_rising', 'イラストを描いています', 4200, 600), ...art(202, 'synth_newcomer', '画师，主页在 bilibili 和 lofter', 30, 9)), headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.includes('/graphql/')) return r.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } });
    return r.request().resourceType() === 'document' ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : r.abort();
  });
  return { requests, id };
}
