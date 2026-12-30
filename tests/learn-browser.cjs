// Node 24 + Playwright. Build with the dummy Supabase URL in browser-smoke.cjs.
// Exercise the real React app and real migrations without contacting external services.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { TEST_USERS, createTestDatabase, asUser } = require('./fixtures.ts');
const { STARTER_PACK } = require('../src/lib/starterPack.ts');
const origin = 'http://127.0.0.1:43197';
const id = TEST_USERS.a;
const key = 'linguadesk.learn.v1.' + id;

async function test() {
  const db = await createTestDatabase();
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
  const sql = asUser(db);
  const user = { id, email: 'learner@example.test', user_metadata: {} };
  const ctx = await browser.newContext({ viewport: { width: 375, height: 730 } });
  await ctx.addInitScript(user => {
    localStorage.setItem('sb-vm-test-auth-token', JSON.stringify({ user, access_token: 'fixture', refresh_token: 'fixture', expires_at: Date.now()/1000+3600 }));
    localStorage.setItem('vocabmaster.autoSpeak','false');
  }, user);
  const errors = [];
  const page = await ctx.newPage();
  const btn = name => page.getByRole('button', { name, exact: true });
  const draft = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  const width = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const query = (text, params) => sql(id, text, params);
  const attempts = [];
  let rows, legacy, loseResponse = true;
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  try {
    for (const w of STARTER_PACK[0].words.slice(0, 4)) {
      await query('insert into public.vocabularies(user_id,word,meaning,example,word_type) values ($1,$2,$3,$4,$5)', [id,w.word,w.meaning,w.example,w.wordType]);
    }
    rows = await query('select * from public.vocabularies');
    const [topic] = await query("insert into public.folders(user_id,name) values ($1,'Environment') returning *", [id]);
    await ctx.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === origin) return route.continue();
      if (url.hostname !== 'vm-test.supabase.co') return route.abort();
      const action = url.pathname.split('/').pop();
      const data = req.postDataJSON() || {};
      const send = json => route.fulfill({ json });
      try {
        if (action === 'user') return send(user);
        if (action === 'quiz_results') return send((await query('select * from public.quiz_results order by created_at desc')).map(r => ({...r,quiz_result_folders:[]})));
        if (action === 'study_sessions') return send(legacy ? [legacy] : []);
        if (action === 'folders') return send(url.searchParams.has('id') ? topic : [topic]);
        if (action === 'vocabularies' && req.method() === 'PATCH') {
          assert.deepEqual(data,{folder_id:topic.id});
          assert.equal(url.searchParams.get('user_id'),'eq.' + id);
          const ids = url.searchParams.get('id').slice(4,-1).split(',');
          assert.deepEqual(ids.sort(),rows.slice(0,2).map(w=>w.id).sort());
          return send(await query('update public.vocabularies set folder_id=$1 where id=any($2::uuid[]) returning id',[topic.id,ids]));
        }
        if (action === 'vocabularies') return send(rows);
        if (action === 'activity_summary_v2') return send({ answers_today: 0, reviews_today: 0, new_today: 0, due_now: 0, current_streak: 0 });
        if (action === 'learning_rewards_v2') return send((await query("select * from public.learning_rewards_v2('UTC',5)"))[0]);
        if (action === 'save_quiz_once') {
          attempts.push(data.p_attempt_id);
          const [result] = await query("select * from public.save_quiz_once($1,'{}',$2,$3,$4,$5)", [
            data.p_attempt_id, data.p_quiz_source, data.p_quiz_format, JSON.stringify(data.p_answers), JSON.stringify(data.p_reviews)]);
          if (loseResponse) {
            loseResponse = false;
            return route.fulfill({status:503,json:{message:'Simulated lost response'}});
          }
          return send(result);
        }
        if (action === 'grammar_request') return send({count:0,plan:{subject:'both'}});
        return send([]);
      } catch (e) {
        errors.push(e.message);
        return route.fulfill({status:400,json:{message:e.message}});
      }
    });
    await page.goto(origin+'/settings');
    await page.getByLabel('Theme').selectOption('dark');
    await page.getByLabel('Interface language').selectOption('vi');
    await page.goto(origin+'/study');
    await btn('Bắt đầu học').waitFor();
    assert(await page.locator('html.dark[lang=vi]').count());
    await page.screenshot({path:'build/phase3-dark.png',fullPage:true});
    await btn('Tùy chỉnh phiên').click();
    await page.getByLabel('Hình thức học').selectOption('manual');
    const formats = page.getByLabel('Loại thẻ');
    assert.match(await formats.innerText(), /Nghĩa → từ/);
    await page.getByLabel('Hình thức học').selectOption('learn');
    await page.getByText('Luyện trước',{exact:true}).click();
    await btn('Bắt đầu luyện').click();
    await btn('Đã hiểu').waitFor();
    const term = await page.locator('main h3').first().textContent();
    const word = rows.find(r => r.word === term);
    assert(word);
    assert((await page.locator('main').textContent()).includes(word.example));
    await page.screenshot({path:'build/vi-intro.png'});
    for (let i = 0; i < 3; i++) await btn('Đã hiểu').click();
    await btn('Gợi ý').click();
    await btn('Gợi ý tiếp').click();
    const content = await page.locator('main').innerText();
    assert.doesNotMatch(content, /Starts with| characters|Your answer|Next hint/);
    await page.screenshot({path:'build/vi-hint.png'});
    await btn('Chưa nhớ').click();
    await btn('Tiếp tục').waitFor();
    await width();
    await btn('Kết thúc sớm').click();
    await btn('Kết thúc phiên').click();
    await page.getByText(/Luyện thử giữ nguyên XP/).waitFor();
    await width();
    console.log('Vietnamese study, unchanged English examples, hints and early finish passed.');
    await width();
    await page.goto(origin+'/settings');
    await page.locator('#appearance select').nth(1).selectOption('en');
    await page.locator('#appearance select').first().selectOption('light');
    await page.goto(origin+'/');
    await btn('3 min').click();
    assert((await page.locator('a[href*="minutes=3"]').count()) > 0);
    await page.screenshot({path:'build/phase3-home.png'});
    await page.getByRole('combobox').first().fill(rows[0].word);
    await page.locator('#global-search-results [role=option]').first().waitFor();
    await page.keyboard.press('Escape');
    await page.goto(origin+'/library');
    await btn('Favorite '+rows[0].word).filter({visible:true}).click();
    await page.reload();
    await page.getByLabel('Filter by status').selectOption('favorite');
    await page.getByText(rows[0].word,{exact:true}).filter({visible:true}).first().waitFor();
    await page.getByLabel('Select '+rows[0].word,{exact:true}).filter({visible:true}).check();
    await width();
    await page.screenshot({path:'build/phase3-library.png',fullPage:true});
    await page.getByRole('link',{name:'Practice',exact:true}).filter({visible:true}).first().click();
    await btn('Got it').waitFor();
    const chosen = await draft();
    assert(chosen.practice);
    assert.deepEqual(chosen.words.map(w=>w.id),[rows[0].id]);
    await btn('End early').click();
    await btn('End session').click();
    await page.getByText(/Practice only. Your XP/).waitFor();
    assert.equal(attempts.length,0);
    await page.goto(origin+'/library');
    for (const row of rows.slice(0,2)) await page.getByLabel('Select '+row.word,{exact:true}).filter({visible:true}).check();
    await page.getByLabel('Move to topic',{exact:true}).selectOption(topic.id);
    await btn('Move').click();
    await page.getByText(/Words moved · 2\/2/).waitFor();
    const moved = await query('select * from public.vocabularies');
    for (const [index, original] of rows.entries()) {
      const after = moved.find(w=>w.id===original.id);
      assert.deepEqual(after,{...original,folder_id:index < 2 ? topic.id : null,updated_at:after.updated_at});
    }
    rows = rows.map(row=>moved.find(w=>w.id===row.id));
    console.log('Appearance, quick duration, search, favorites, selected practice and move isolation passed.');
    await page.goto(origin+'/study');
    await btn('Start learning').waitFor();
    await width();
    await page.screenshot({path:'build/learn-plan.png',fullPage:true});
    await btn('Start learning').click();
    await btn('Got it').waitFor();
    await page.screenshot({path:'build/learn-intro.png'});
    await btn('Got it').click();
    await btn('Got it').click();
    await btn('Got it').click();
    await btn('Hint').click();
    await btn('Next hint').click();
    assert.equal((await draft()).hintLevel,2);
    const checkpoint = await draft();
    await btn('Pause').click();
    await page.waitForURL(origin+'/');
    await page.getByRole('link',{name:'Resume',exact:true}).click();
    await btn('I don’t know').waitFor();
    assert.deepEqual(await draft(), checkpoint);
    await page.screenshot({path:'build/learn-question.png'});
    assert.equal(attempts.length,0);
    const other = await ctx.newPage();
    await other.goto(origin+'/study');
    await other.getByRole('button',{name:'I don’t know'}).waitFor();
    await btn('I don’t know').click();
    await other.getByRole('button',{name:'I don’t know'}).click();
    await other.getByText(/changed in another tab/).waitFor();
    await other.close();
    await page.reload();
    await btn('Continue').waitFor();
    assert((await draft()).feedback.skip);
    await page.setViewportSize({width:320,height:650});
    let keyboardChecked = false;
    const types = new Set();
    for (let n=0; n<60; n++) {
      const s = await draft();
      if (!s || s.finished) break;
      await width();
      if (s.feedback) await btn('Continue').click();
      else if (!s.check) await btn('Got it').click();
      else {
        const q = s.check;
        types.add(q.mask ? 'letters' : q.type);
        if (q.options.length) await page.getByRole('button',{name:new RegExp(q.correctAnswer)}).first().click();
        else {
          if (q.mask) await page.screenshot({path:'build/learn-letters.png'});
          await page.getByRole('textbox').fill(q.missing || q.correctAnswer);
          if (!keyboardChecked) {
            await page.setViewportSize({width:320,height:330});
            await page.waitForFunction(() => {
              const input = document.querySelector('form input');
              const check = document.querySelector('form button');
              return input && check && input.getBoundingClientRect().top >= 0 && check.getBoundingClientRect().bottom <= innerHeight + 1;
            });
            await page.screenshot({path:'build/phase3-keyboard.png'});
            keyboardChecked = true;
            await page.setViewportSize({width:320,height:650});
          }
          await btn('Check').click();
        }
      }
    }
    assert(keyboardChecked);
    await btn('Retry save').waitFor();
    // Server committed, but the response was lost. Reconnect must reuse the same attempt.
    await page.evaluate(() => localStorage.setItem('linguadesk.reliability.v1','on'));
    await ctx.setOffline(true);
    await page.getByText(/Offline\. Keep this tab/).waitFor();
    await ctx.setOffline(false);
    await page.getByText(/Saved 4 words/).waitFor();
    await width();
    assert.equal(await draft(),null);
    assert.equal(attempts.length,2);
    assert.equal(new Set(attempts).size,1);
    const stored = await query('select * from public.quiz_results');
    assert.equal(stored.length,1);
    assert.equal(stored[0].answer_details.length,4);
    for (const answer of stored[0].answer_details) {
      assert.equal(answer.adaptive.filter(t => t.round === 'final').length,1);
      assert(!('response' in answer) && !('answer' in answer));
      assert(answer.adaptive.every(t => Object.keys(t).every(k => ['skill','outcome','round','peer'].includes(k))));
    }
    await page.getByText('Skills this session').click();
    await width();
    await page.screenshot({path:'build/learn-summary.png',fullPage:true});
    await page.goto(origin+'/library');
    await btn('Skills for '+rows[0].word).filter({visible:true}).click();
    await page.getByText('Not tested').first().waitFor();
    await page.getByText('Recall',{exact:true}).waitFor();
    await width();
    await page.screenshot({path:'build/learn-skills.png'});
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({state:'hidden'});
    assert.equal((await query('select * from public.review_logs')).length,4);
    assert.equal((await query("select * from public.learning_rewards_v2('UTC',5)"))[0].today_credits,4);
    assert.equal((await query('select * from public.vocabularies where interval_days=1 and repetitions=1')).length,4);
    assert.equal((await sql(TEST_USERS.b, 'select * from public.review_logs')).length,0);
    assert(types.has('letters') && types.has('typing') && types.has('cloze') && types.has('mcq'));
    console.log('Interleaved checks:', [...types], 'Pause/reload/stale tab/lost response, 4 dates and 4 credits passed.');
    rows = await query('select * from public.vocabularies');
    await page.goto(origin+'/study');
    await btn('Customize session').click();
    await page.getByText('Practice ahead',{exact:true}).click();
    await btn('Start practice').click();
    await btn('I don’t know').click();
    await btn('Continue').click();
    await btn('End early').click();
    await btn('End session').click();
    await page.getByText(/Practice only. Your XP/).waitFor();
    assert.equal(attempts.length,2);
    await query("update public.vocabularies set next_review_at = now() - interval '1 hour' where id=$1", [rows[0].id]);
    rows = await query('select * from public.vocabularies');
    await page.goto(origin+'/study');
    await btn('Quick review').click();
    await btn('Start quick review').click();
    for (let i=0; i<3; i++) {
      await btn('I don’t know').click();
      await btn('Continue').click();
    }
    await page.getByText(/Saved 1 word/).waitFor();
    assert.equal((await query('select * from public.mistake_logs where not resolved')).length,1);
    assert.equal((await query('select * from public.review_logs')).length,5);
    assert.equal((await query("select * from public.learning_rewards_v2('UTC',5)"))[0].today_credits,4);
    console.log('Due-only quick review, three-miss limit, single mistake and no duplicate XP passed.');
    rows = await query('select * from public.vocabularies');
    // Simulate a browser voice and a device error. Never play speech or record actual audio.
    await ctx.addInitScript(() => {
      Object.defineProperty(window,'speechSynthesis',{value:{
        getVoices:()=>[{lang:'en-US',name:'Fixture English'}], cancel(){},
        speak(u){window.lastRate=u.rate; if (window.noVoice) u.onerror(); else u.onend();}
      }});
      window.SpeechSynthesisUtterance = class { constructor(text){this.text=text;} };
    });
    const snapshot = await query('select * from public.vocabularies order by id');
    // Only the browser fixture sees these dates. The database must remain unchanged.
    rows = [ {...rows[1],last_reviewed_at:new Date(Date.now()-86400000).toISOString(),next_review_at:new Date(0).toISOString()} ];
    await page.goto(origin+'/study');
    await btn('Start learning').click();
    await page.getByText(/Next-day check · No hints/).waitFor();
    assert.equal(await btn('Hint').count(),0);
    await btn('End early').click();
    await btn('End session').click();
    await page.getByText(/No review dates changed/).waitFor();
    rows = [{ ...rows[0],last_reviewed_at:null,id:crypto.randomUUID() }];
    for (const failure of [false,true]) {
      await page.goto(origin+'/study');
      await page.getByLabel('Listening & dictation').check();
      await btn('Customize session').click();
      await page.getByText('Practice ahead',{exact:true}).click();
      await btn('Start practice').click();
      await btn('Listen').waitFor();
      assert(await page.getByRole('textbox').isDisabled());
      if (failure) await page.evaluate(()=>{window.noVoice=true;});
      await btn('Play slowly').click();
      await width();
      if (failure) {
        await page.getByText(/Audio unavailable/).waitFor();
        await btn('Switch to text for this session').click();
        assert.equal((await draft()).questions,0);
      } else {
        assert.equal(await page.evaluate(()=>window.lastRate),0.7);
        await page.getByRole('textbox').fill(rows[0].word);
        await btn('Check').click();
        await btn('Continue').click();
        await page.getByText(/Final challenge · No hints/).waitFor();
        assert.equal(await btn('Hint').count(),0);
      }
      await page.getByRole('textbox').fill((await draft()).check.correctAnswer);
      await btn('Check').click();
      await btn('Continue').click();
      await page.getByText(/Practice only. Your XP/).waitFor();
    }
    rows = ['affect', 'effect'].map((word,i)=>({...rows[0],word,example:'',meaning:i?'result':'influence',id:crypto.randomUUID()}));
    await page.goto(origin+'/study');
    await btn('Customize session').click();
    await page.getByText('Practice ahead',{exact:true}).click();
    await btn('Start practice').click();
    await page.getByRole('textbox').waitFor();
    const first = (await draft()).check.correctAnswer;
    const second = first === 'affect' ? 'effect' : 'affect';
    await page.getByRole('textbox').fill(second);
    await btn('Check').click();
    await page.getByText(/You chose/).waitFor();
    await width();
    await btn('Continue').click();
    await page.getByRole('textbox').fill(second.slice(0,3)+'cet');
    await btn('Check').click();
    await page.getByText(/Swap/).waitFor();
    await page.screenshot({path:'build/learn-spelling.png',fullPage:true});
    await btn('Continue').click();
    await page.getByText('Tell them apart').waitFor();
    await page.getByRole('button',{name:new RegExp(first)}).first().click();
    await btn('Continue').click();
    assert.equal((await draft()).check.missing,'ec');
    await btn('End early').click();
    await btn('End session').click();
    await page.getByText(/Practice only. Your XP/).waitFor();
    rows = rows.map(r=>({...r,status:'new'}));
    await page.goto(origin+'/study');
    await page.getByLabel('Listening & dictation').check();
    await btn('Start learning').click();
    await btn('Got it').click();
    await btn('Got it').click();
    await page.getByRole('button',{name:/^A (affect|effect)/}).click();
    await btn('Continue').click();
    await page.getByText('Listen and choose',{exact:true}).waitFor();
    const correct = page.getByRole('button',{name:new RegExp((await draft()).check.correctAnswer)});
    assert(await correct.isDisabled());
    await btn('Listen').click();
    await correct.click();
    await btn('Continue').click();
    await btn('End early').click();
    await btn('End session').click();
    await page.getByText(/No review dates changed/).waitFor();
    assert.deepEqual(await query('select * from public.vocabularies order by id'),snapshot);
    assert.equal(attempts.length,3);
    console.log('Adaptive JSON, skills, next-day, dictation, silent fallback and unchanged database passed.');
    rows = await query('select * from public.vocabularies');
    legacy = (await query('select * from public.start_study_session($1,false)', [rows.map(r=>r.id)]))[0];
    await page.setViewportSize({width:1280,height:800});
    await page.goto(origin+'/study?start=1');
    await page.getByRole('button', {name:/Show answer/}).first().waitFor();
    assert.equal(await draft(),null);
    await page.goto(origin+'/settings');
    await page.getByLabel('Interface language').selectOption('vi');
    await page.setViewportSize({width:320,height:700});
    await page.goto(origin+'/study');
    await page.getByRole('button',{name:/Xem đáp án/}).first().click();
    const bar = page.getByRole('group',{name:'Đánh giá thẻ'});
    for (const label of ['Quên','Khó','Nhớ','Dễ']) {
      await bar.getByRole('button',{name:new RegExp('^'+label)}).waitFor();
    }
    const ratings = await bar.innerText();
    assert.doesNotMatch(ratings, /Again|days?|cards|Done|then/);
    await width();
    await page.screenshot({path:'build/vi-rating.png',fullPage:true});
    assert.deepEqual((await query('select * from public.study_sessions'))[0],legacy);
    assert.deepEqual(errors,[]);
    console.log('Practice isolation and legacy flashcard resume passed.');
  } catch(e) {
    console.error(errors, (await page.locator('body').innerText()).slice(0,800));
    throw e;
  } finally {
    await browser.close();
    await db.close();
  }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
