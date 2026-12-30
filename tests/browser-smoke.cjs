// Run against a local production build with NEXT_PUBLIC_SUPABASE_URL=https://vm-test.supabase.co
// and a dummy public key. All API traffic stays inside Playwright.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const origin = 'http://127.0.0.1:43197';
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'learner@example.test', user_metadata: {} };
const auth = { access_token: 'fixture', refresh_token: 'fixture', expires_at: Math.floor(Date.now()/1000)+3600, user };
const counts = { current_streak: 0, best_streak: 0, answers_today: 0, new_today: 0, reviews_today: 0, due_now: 0 };
let size = 40, session, writes = 0, reset = 0, updated = 0, quiz, quizWrites = 0;
const row = i => ({
  id: 'word-' + i, word: 'example' + i, word_type: 'noun', meaning: 'meaning ' + i, example: 'An example' + i + ' sentence.',
  interval_days: 0, ease_factor: 2.5, lapses: 0, repetitions: 0, productive_successes: 0,
  folder_id: null, suspended_at: null, created_at: '2026-01-01', next_review_at: '2026-01-01', status: 'new',
  phonetic: '/sample/', notes: 'private', collocations: [], word_family: [], synonyms: [],
});

async function api(route) {
  const req = route.request();
  const url = new URL(req.url());
  if (url.origin === origin) return route.continue();
  if (url.hostname !== 'vm-test.supabase.co') return route.abort();
  const action = url.pathname.split('/').pop();
  const body = req.postDataJSON() || {};
  const send = (json, headers = {}, status = 200) => route.fulfill({status, json, headers});
  if (action === 'recover') { reset++; return send({}); }
  if (action === 'user') { if(req.method() === 'PUT') updated++; return send(user); }
  if (action === 'activity_summary') return send(counts);
  if (action === 'learning_rewards') {
    const complete = quizWrites !== 3;
    return send({total_credits: complete ? 26 : 23, today_credits: complete ? 6 : 3,
      best_quiz_day: 10, active_days: 3, challenge_ids: complete ? [] : ['word-4','word-5']});
  }
  if (action === 'study_sessions') return send(session ? [session] : []);
  if (action === 'user_settings') return send([]);
  if (action === 'vocabularies') {
    const p = url.searchParams, cols = p.get('select'), from = Number(p.get('offset')||0);
    const ids = p.get('id');
    const rows = ids ? ids.slice(4,-1).split(',').map(id => row(Number(id.slice(5)))) :
      Array.from({length: Math.min(Number(p.get('limit') || 1000), size-from)}, (_,i)=>row(from+i));
    const selected = cols && cols !== '*' ? rows.map(r=>Object.fromEntries(cols.split(',').map(c=>[c,r[c]]))) : rows;
    return send(selected, { 'content-range': from+'-'+(from+rows.length-1)+'/'+size, 'access-control-expose-headers':'Content-Range' });
  }
  if (action === 'start_study_session') {
    session = { id: 'session-'+size, current_index:0, vocabulary_ids:body.p_vocabulary_ids, relearn_flags:[], learning_flags:[], rating_counts:{}, practice_only:false };
    return send(session);
  }
  if (action === 'record_study_session_review') {
    if (body.p_expected_index !== session.current_index) return send({code:'40001',message:'Session changed'}, {}, 409);
    session.current_index++;
    writes++;
    return send(session);
  }
  if (action === 'save_quiz_once') {
    quiz = body;
    quizWrites++;
    return send({ id:'result', created_at:new Date().toISOString(), total_questions:1, correct_count:1, wrong_count:0, score_percent:100 });
  }
  return send([]);
}

async function main() {
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || undefined});
  const ctx = await browser.newContext({ viewport: { width: 375, height: 730 }, isMobile: true, hasTouch: true });
  await ctx.route('**/*', api);
  const page = await ctx.newPage();
  const errors = [];
  page.setDefaultTimeout(7000);
  page.on('pageerror', e=>errors.push(e.message));
  const button = (name, p=page) => p.getByRole('button',{ name }).first();
  const checkWidth = async () => assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow at ' + page.url());
  try {
    await page.goto(origin+'/auth');
    await button(/Forgot password/).click();
    await page.locator('#auth-email').fill(user.email);
    await button(/Send reset link/).click();
    await page.getByText(/check your email/i).waitFor();
    assert.equal(reset,1);
    await checkWidth();
    await page.goto(origin+'/auth?reset=1#error_code=otp_expired');
    await page.getByText(/invalid or expired/).waitFor();
    assert.equal(updated,0);
    await page.goto('about:blank');
    await page.goto(origin+'/auth?reset=1#access_token=fixture&refresh_token=fixture&token_type=bearer&expires_in=3600&type=recovery');
    await page.getByLabel('New password',{exact:true}).fill('test-password');
    await page.getByLabel('Confirm new password').fill('wrong-password');
    await button(/Update password/).click();
    await page.getByText(/do not match/).waitFor();
    await page.getByLabel('Confirm new password').fill('test-password');
    await button(/Update password/).click();
    await page.getByText(/Password updated/).waitFor();
    assert.equal(updated,1);
    console.log('Recovery flow passed');
    await ctx.addInitScript(data => {
      localStorage.setItem('sb-vm-test-auth-token', JSON.stringify(data));
      localStorage.setItem('vocabmaster.studyPrefs',JSON.stringify({mode:'classic'}));
    },auth);

    await page.goto(origin+'/quiz?ids=word-0,word-1&format=typing');
    const input=page.getByLabel('Type the English word');
    await input.fill('bad');
    await button(/^Check$/).click();
    await button(/Flag a problem/).click();
    await button(/Next question/).click();
    await input.fill('example'+(await page.getByText(/^meaning [01]$/).first().innerText()).split(' ')[1]);
    await button(/^Check$/).click();
    await page.evaluate(() => localStorage.setItem('linguadesk.reliability.v1','on'));
    await ctx.setOffline(true);
    await page.getByText(/Offline\. Keep this tab open until/).waitFor();
    await button(/View results/).click();
    await page.getByText(/Offline\. Keep this tab open to retry/).waitFor();
    assert.equal(quizWrites,0);
    await ctx.setOffline(false);
    await page.getByText(/Flagged for review/).waitFor();
    assert.equal(quizWrites,1);
    await page.evaluate(() => localStorage.removeItem('linguadesk.reliability.v1'));
    console.log('Offline quiz reconnected with one save.');
    assert.equal(quiz.p_answers[0].flagged,true);
    assert.equal(quiz.p_reviews.length,0);
    await checkWidth();
    console.log('Quiz flagging and quick check passed');
    await page.getByText('30 XP today').waitFor();
    await page.goto(origin+'/quiz?ids=word-2&format=typing');
    await button(/Show hint/).click();
    await button(/Save & exit/).click();
    await button(/Start scheduled review/).click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await button(/^Resume$/).click();
    await page.getByText('/sample/', {exact:true}).waitFor();
    await input.fill('example2');
    await input.press('Enter');
    await button(/View results/).click();
    await page.getByText(/correct with hints/).waitFor();
    assert.equal(quiz.p_answers[0].hinted,true);
    assert.equal(quizWrites,2);
    await page.goto(origin+'/quiz?ids=word-3&format=typing');
    await input.fill('wrong');
    await button(/^Check$/).click();
    await button(/View results/).click();
    await button(/Review missed cards/).click();
    await page.getByText('example3', {exact:true}).waitFor();
    await button(/Show meaning/).click();
    await page.getByText('meaning 3', {exact:true}).waitFor();
    await button(/Finish practice/).click();
    await button(/Retry 1 missed/).click();
    await button(/Back to results/).click();
    await page.getByText('Quiz completed!').waitFor();
    await button(/Retry 1 missed/).click();
    await input.fill('example3');
    await button(/^Check$/).click();
    await button(/View results/).click();
    await page.getByText('Retry round complete').waitFor();
    assert.equal(quizWrites,3);
    assert.equal(session,undefined);
    assert.equal(await page.getByLabel('Learning rewards').count(),0);
    console.log('Hint persistence, saved quiz protection and unsaved practice passed');
    await page.goto(origin+'/');
    await page.getByText('Level 2',{exact:true}).waitFor();
    await page.getByText(/Achievements · 2\/3/).click();
    await page.getByText('Sharp recall').waitFor();
    for (const width of [320,375,1280]) {
      await page.setViewportSize({width, height: 850});
      await checkWidth();
      if (process.env.CAPTURE) {
        const rewards = page.getByLabel('Learning rewards');
        await rewards.evaluate(el => el.scrollIntoView({block:'center'}));
        await rewards.screenshot({path:'build/rewards-'+width+'.png'});
      }
    }
    await page.getByRole('link',{name:/Quick check · 2 words/}).click();
    for (let i=0; i<2; i++) {
      await input.fill('example'+(await page.getByText(/^meaning [45]$/).first().innerText()).split(' ')[1]);
      await input.press('Enter');
      if (!i) await button(/Next question/).click();
    }
    await page.getByText('2 in a row without hints').waitFor();
    await button(/View results/).click();
    await page.getByText('Daily challenge complete').waitFor();
    assert.deepEqual(quiz.p_answers.map(a=>a.vocabulary_id).sort(),['word-4','word-5']);
    assert.equal(quiz.p_reviews.length,0);
    console.log('Dashboard XP, daily challenge and achievements passed');
    for (const width of [320, 375, 768]) {
      await page.setViewportSize({width, height: 730});
      await page.goto(origin+'/library?q=example1');
      await page.getByText('example1',{exact:true}).filter({visible:true}).first().waitFor();
      await checkWidth();
    }
    await page.setViewportSize({width:375,height:730});

    const manualStudy = async () => {
      await page.goto(origin+'/study',{waitUntil:'domcontentloaded'});
      await button(/Customize session/).click();
      await page.getByLabel('Session style').selectOption('manual');
      await button(/Start flashcards/).click();
    };
    await manualStudy();
    const show = button(/Show answer/);
    await show.waitFor();
    await checkWidth();
    await show.click();
    await checkWidth();
    await ctx.setOffline(true);
    await button(/^Easy/).click();
    await button(/Undo last rating/).click();
    await show.click();
    await button(/^Easy/).click();
    await page.getByText(/Offline ·/).waitFor();
    await ctx.setOffline(false);
    await page.reload();
    await page.getByText(/Card 2 of /i).first().waitFor();
    assert.equal(writes,1);
    const other = await ctx.newPage();
    await other.goto(origin+'/study');
    await button(/Show answer/, other).waitFor();
    await page.bringToFront();
    await show.click();
    await button(/^Easy/).click();
    await page.getByText(/Progress saved/).first().waitFor({timeout:20000});
    await other.bringToFront();
    await button(/Show answer/, other).click();
    await button(/^Easy/,other).click();
    await other.getByText('Sync interrupted').waitFor({timeout:20000});
    await other.close();
    assert.equal(writes,2);
    console.log('Offline, undo, reload and stale second tab passed');

    for (size of [40,1000,10000,50000]) {
      const times=[];
      for (let i=0;i<Number(process.env.RUNS || 3);i++) {
        session=null;
        const start=Date.now();
        await manualStudy();
        await show.waitFor({timeout:20000});
        times.push(Date.now()-start);
        assert.equal(session.vocabulary_ids.length,10);
      }
      times.sort((a,b)=>a-b);
      console.log(size, 'words (ms)', times, 'p50',times[Math.ceil(times.length*.5)-1], 'p95',times[Math.ceil(times.length*.95)-1]);
    }
    assert.deepEqual(errors,[]);
  } catch(e) {
    console.error(page.url().split('#')[0],errors,(await page.locator('body').innerText()).slice(0,560));
    throw e;
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
