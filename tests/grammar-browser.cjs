// Same local build and Playwright environment as tests/browser-smoke.cjs.
// Grammar requests run the production migration against disposable Postgres.
const { chromium } = require('playwright');
const { createTestDatabase, TEST_USERS, asUser } = require('./fixtures.ts');
const assert = require('node:assert/strict');
const x = require('xlsx');
const origin = 'http://127.0.0.1:43197';
async function main() {
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || undefined});
  const db = await createTestDatabase();
  const sql = asUser(db);
  await db.query('insert into grammar.publishers values ($1)', [TEST_USERS.a]);
  let page;
  const writes = [];
  const words = [
    {id:TEST_USERS.a,word:'mitigate',meaning:'reduce',example:'Mitigate the risk.'},
    {id:TEST_USERS.b,word:'migrate',meaning:'move',example:'Birds migrate.'},
  ];
  const errors = [];
  let chain = Promise.resolve();
  async function open(id) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 730 } });
    const user = { id, email: 'user@example.test', user_metadata: {} };
    await ctx.addInitScript(
      (user) =>
        localStorage.setItem(
          'sb-vm-test-auth-token',
          JSON.stringify({
            user,
            access_token: 'fixture',
            refresh_token: 'fixture',
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          }),
        ),
      user,
    );
    await ctx.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === origin) return route.continue();
      if (url.hostname !== 'vm-test.supabase.co') return route.abort();
      const action = url.pathname.split('/').pop(),
        body = req.postDataJSON() || {};
      const send = (json) => route.fulfill({ json });
      if (req.method() !== 'GET' && !['activity_summary_v2','learning_rewards_v2'].includes(action)
        && !(action === 'grammar_request' && ['catalog','home'].includes(body.op))) writes.push(body.op || action);
      if (action === 'vocabularies') return send(words.filter(w => !url.searchParams.has('word') ||
        url.searchParams.get('word') === 'ilike.' + w.word));
      if (action === 'mistake_logs') return send([{id:'m',vocabulary_id:words[0].id,word:'mitigate',meaning:'reduce',
        question_type:'typing',user_answer:'mitigete',correct_answer:'mitigate',created_at:new Date().toISOString(),resolved:false}]);
      if (action === 'quiz_results') return send([{quiz_result_folders:[],answer_details:[{
        mode:'cloze',vocabulary_id:words[0].id,adaptive:[{skill:'context',outcome:'miss',peer:words[1].id}]}]}]);
      if (action === 'user') return send(user);
      if (action === 'grammar_request' || action === 'activity_summary_v2' || action === 'learning_rewards_v2') {
        chain = chain.then(async () => {
          try {
            const rows =
              action === 'grammar_request'
                ? await sql(id, 'select public.grammar_request($1,$2,$3) as data', [
                    body.op,
                    JSON.stringify(body.p),
                    body.tz,
                  ])
                : await sql(
                    id,
                    action === 'activity_summary_v2'
                      ? "select * from public.activity_summary_v2('UTC')"
                      : "select * from public.learning_rewards_v2('UTC',5)",
                  );
            await send(action === 'grammar_request' ? rows[0].data : rows[0]);
          } catch (e) {
            errors.push(e.message);
            await route.fulfill({ status: 400, json: { message: e.message } });
          }
        });
        return chain;
      }
      return send([]);
    });
    page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    page.setDefaultTimeout(9000);
  }
  const button = (name) => page.getByRole('button', { name }).first();
  const check = async (name) => {
    for (const width of [320, 375, 768, 1280]) {
      await page.setViewportSize({ width, height: 820 });
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        name + ' overflows ' + width,
      );
      if (process.env.CAPTURE) await page.screenshot({ path: 'build/grammar-' + name + '-' + width + '.png' });
    }
  };
  try {
    await open(TEST_USERS.a);
    await page.goto(origin + '/import?subject=grammar');
    await button('Load sample set').click();
    await page.getByText(/4 new/).waitFor();
    await page.locator('summary').filter({hasText:/Row 2/}).click();
    await button('B · is').click();
    await button('Check answer').click();
    await page.getByText('Correct',{exact:true}).waitFor();
    await page.reload();
    const wb = x.readFile('public/Grammar-Import-v1.xlsx');
    wb.Sheets.Exercises = wb.Sheets.Examples;
    await page.locator('input[type=file]').setInputFiles({
      name: 'Unit 4.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: x.write(wb, { bookType: 'xlsx', type: 'buffer' }),
    });
    await page.getByText(/4 new/).waitFor();
    await check('preview');
    await button('Save draft').click();
    await button(/^Publish$/).click();
    await page.getByText('Published to all learners.').waitFor();
    await open(TEST_USERS.b);
    writes.length = 0;
    await page.goto(origin + '/grammar/T03');
    await button(/^has mitigated$/).click();
    await page.getByText(/Từ trong thư viện/).waitFor();
    await page.getByText(/Bạn còn nhớ/).click();
    await page.getByText('Mitigate the risk.').waitFor();
    await button(/^I have submitted/).click();
    await page.getByText(/đúng 1\/2/).waitFor();
    await check('lesson-feedback');
    await button('Thử lại').click();
    await button(/^has mitigated$/).click();
    await button(/^I submitted/).click();
    await page.getByText(/đúng 2\/2/).waitFor();
    await page.goto(origin + '/weak-words');
    await button(/Spelling/).click();
    await page.getByText('mitig_te').waitFor();
    await button(/^e$/).click();
    await page.getByText(/different letter/).waitFor();
    await button(/^a$/).click();
    await page.getByText(/mitigete → mitigate/).waitFor();
    await page.getByText(/mitigate \/ migrate/).click();
    await button(/^migrate$/).click();
    await page.locator('p[role=status]').filter({hasText:/✗ mitigate/}).waitFor();
    await button(/Next meaning/).click();
    await button(/^migrate$/).click();
    await page.locator('p[role=status]').filter({hasText:/✓ migrate/}).waitFor();
    await page.getByText(/Compare meanings/).click();
    await page.getByText('Birds migrate.').waitFor();
    await check('repairs');
    assert.deepEqual(writes,[]);
    await page.goto(origin + '/grammar');
    await page.getByText('Full lesson', { exact: true }).first().waitFor();
    await check('topics');
    await page.getByRole('link', { name: /H03/ }).click();
    await page.getByText(/If I had accepted the job, I would live in/).waitFor();
    await button('Mark as read').click();
    await button('Lesson read').waitFor();
    await page.getByRole('link', { name: /Xem tiếp/ }).click();
    await page.waitForURL('**/grammar/H04');
    await page.goto(origin + '/grammar');
    await page.getByText(/1\/48 read/).waitFor();
    await page.getByLabel('Topic status').selectOption('unread');
    assert.equal(await page.locator('li a[href^="/grammar/"]').count(), 47);
    assert.equal(await page.locator('a[href="/grammar/H03"]').count(), 0);
    await page.getByLabel('Topic status').selectOption('');
    await page.getByRole('combobox',{ name:'Search vocabulary and grammar' }).fill('T03');
    await page.getByRole('option',{name:/T03/}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByLabel('Search topics').fill('hien tai hoan thanh');
    await page.getByRole('link', { name: /T03/ }).click();
    await button('Mark as read').click();
    await button('Lesson read').waitFor();
    await check('lesson');
    await page.getByRole('link', { name: /Practise 1 question/ }).click();
    await button(/Start · 1/).waitFor();
    await check('practice');
    await button(/Start · 1/).click();
    await button(/Show hint/).click();
    await page.getByText(/Xác định khoảng/).waitFor();
    await page.reload();
    await button(/^Resume$/).click();
    await page.getByText(/Xác định khoảng/).waitFor();
    await check('session');
    const input = page.getByLabel('Your answer');
    await input.fill('have finished');
    await input.press('Enter');
    await button('View results').click();
    await button('Retry missed').waitFor();
    await check('results');
    await button('Retry missed').click();
    await input.fill('finished');
    await input.press('Enter');
    await button('View results').click();
    await page.getByText(/Retry · 1\/1/).waitFor();
    await page.goto(origin + '/weak-words?subject=grammar');
    await page.getByText(/finish.*yesterday/).waitFor();
    await page.goto(origin + '/quiz?subject=grammar&topic=S03');
    await page.getByText('Quick check', { exact: false }).first().click();
    await button(/Start · 1/).click();
    await page.getByText('is', { exact: true }).click();
    await button('Submit answer').click();
    await button('View results').click();
    await page.getByText('Grammar results · 1/1').waitFor();
    await page.getByText('5 XP today').waitFor();
    await page.goto(origin + '/settings');
    await page.getByLabel('Daily subjects').selectOption('grammar');
    await page.getByLabel('Grammar questions per day').selectOption('10');
    await button('Save subjects').click();
    await button('Plan saved').waitFor();
    await page.goto(origin + '/');
    await page.getByText(/2 \/ 10 questions today/).waitFor();
    await check('home');
    await page.goto(origin + '/quiz?subject=grammar&topic=C02');
    await button(/Start · 1/).click();
    await button('Pause').click();
    await button('Resume').waitFor();
    await page.goto(origin + '/');
    await page.getByRole('link', { name: 'Resume grammar' }).click();
    await input.fill('We played outside despite the rain.');
    await input.press('Enter');
    await button('View results').click();
    await page.getByText('Grammar results · 1/1').waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'Publisher, learner, four viewports, keyboard, hint reload, retry, mistakes and quick check passed.',
    );
  } catch (e) {
    console.error(page.url(), errors, (await page.locator('body').innerText()).slice(0, 1200));
    throw e;
  } finally {
    await browser.close();
    await db.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
