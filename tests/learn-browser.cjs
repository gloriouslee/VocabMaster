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
    await ctx.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === origin) return route.continue();
      if (url.hostname !== 'vm-test.supabase.co') return route.abort();
      const action = url.pathname.split('/').pop();
      const data = req.postDataJSON() || {};
      const send = json => route.fulfill({ json });
      try {
        if (action === 'user') return send(user);
        if (action === 'study_sessions') return send(legacy ? [legacy] : []);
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
          await btn('Check').click();
        }
      }
    }
    await btn('Retry save').waitFor();
    await btn('Retry save').click();
    await page.getByText(/Saved 4 words/).waitFor();
    await width();
    assert.equal(await draft(),null);
    assert.equal(attempts.length,2);
    assert.equal(new Set(attempts).size,1);
    assert.equal((await query('select * from public.quiz_results')).length,1);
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
    legacy = (await query('select * from public.start_study_session($1,false)', [rows.map(r=>r.id)]))[0];
    await page.setViewportSize({width:1280,height:800});
    await page.goto(origin+'/study?start=1');
    await page.getByRole('button', {name:/Show answer/}).first().waitFor();
    assert.equal(await draft(),null);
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
