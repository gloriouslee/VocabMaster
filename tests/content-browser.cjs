// Run with the same disposable Next build as learn-browser.cjs. No real credentials.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {STARTER_PACK} = require('../src/lib/starterPack.ts');
const origin = 'http://127.0.0.1:43197';
const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const now = new Date().toISOString();
const user = {id,email:'student@example.test',user_metadata:{}};
const rows = STARTER_PACK[0].words.map((w,i) => ({
  ...w,position:i,id:'word-'+i,word_type:w.wordType,status:i===0?'mastered':'learning',
  created_at:now,next_review_at:now,interval_days:5,repetitions:1,ease_factor:2.5,
  folder_id:null,suspended_at:null,notes:'',word_family:[],synonyms:[]
}));
async function test(){
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || undefined});
  const ctx = await browser.newContext({viewport:{width:375,height:800}});
  const writes = [], errors = [];
  await ctx.addInitScript(user => localStorage.setItem('sb-vm-test-auth-token', JSON.stringify({
    user, access_token:'fixture',refresh_token:'fixture',expires_at:Date.now()/1000+3600
  })),user);
  await ctx.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.hostname !== 'vm-test.supabase.co') return route.abort();
    const action = url.pathname.split('/').pop();
    const send = json => route.fulfill({json});
    if (req.method() !== 'GET' && !['get_collection','get_collection_words','grammar_request','activity_summary_v2','learning_rewards_v2'].includes(action))
      writes.push(action);
    switch(action){
      case 'user': return send(user);
      case 'learning_rewards_v2': return send({total_credits:0,today_credits:0,best_quiz_day:0,active_days:0,challenge_ids:[]});
      case 'get_collection': return send([{title:'Environment',word_count:8,level:'B2',visibility:'public',tags:[],subscriber_count:1}]);
      case 'get_collection_words': return send(rows);
      case 'vocabularies': return send(rows.slice(0,3));
      case 'mistake_logs': return send([{id:'m1',vocabulary_id:'word-0',created_at:now,word:'mitigate',meaning:'reduce',
        user_answer:'mitigete',correct_answer:'mitigate',resolved:true}]);
      case 'quiz_results': return send([{id:'q1',total_questions:3,correct_count:2,wrong_count:1,score_percent:67,created_at:now,quiz_result_folders:[],answer_details:rows.slice(0,3)
        .map((r,i)=>({mode:'typing',correct:i!==0,vocabulary_id:r.id}))}]);
      case 'review_logs': return send([{rating:'good',vocabulary_id:rows[0].id}]);
      case 'activity_summary_v2': return send({answers_today:0,reviews_today:0,new_today:0,due_now:0,current_streak:0});
      case 'grammar_request': return send({count:0,plan:{subject:'both'}});
      default: return send([]);
    }
  });
  const page = await ctx.newPage();
  page.on('pageerror',e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const button = name => page.getByRole('button',{name}).first();
  async function widths(){
    for(const width of [320,375,768,1280]){
      await page.setViewportSize({width,height:800});
      assert(await page.evaluate(()=> document.documentElement.scrollWidth <= innerWidth),'overflow at '+width);
    }
  }
  try {
    await page.goto(origin+'/explore/collection?id='+id);
    await page.getByText(/Mastered 1\/8/).waitFor();
    await button(/Try this set/).click();
    for(const [i,w] of rows.slice(0,5).entries()){
      await page.getByRole('button',{name:w.word,exact:true}).click();
      if(!i) await widths();
      await button(i===4 ? /^See results$/ : /^Next$/).click();
    }
    await page.getByText(/Correct · 5\/5/).waitFor();
    await page.goto(origin+'/import');
    await page.getByLabel('Paste a vocabulary list').fill('window - cửa sổ\nmitigate - other meaning');
    await button(/Preview pasted list/).click();
    await page.getByText(/Same spelling/).waitFor();
    await button(/^Edit window/).click();
    await page.getByLabel('Example',{exact:true}).fill('Open the window.');
    await page.getByLabel('Pronunciation',{exact:true}).fill('/test/');
    await page.getByLabel(/Phrases \(separate/).fill('open the window; a large window');
    await button(/Finish editing window/).click();
    assert.equal(await page.getByText('Ready for gap practice').locator('..').locator('dd').innerText(),'1');
    await widths();
    await page.goto(origin+'/');
    await page.getByText('Your skill report').click();
    await page.getByText(/2\/3 · 67%/).waitFor();
    await button(/Read & write in context/).click();
    await button(/Fill the gaps/).click();
    const section = page.locator('section').filter({has:page.getByLabel('Your writing')}).last();
    await section.locator('input').fill('mitigate');
    await section.getByRole('button',{name:'Check answer'}).click();
    await section.getByText('Correct',{exact:true}).waitFor();
    await page.getByLabel('Your writing').fill('We can mitigate the effects of deforestation.');
    await button(/Review word use/).click();
    await page.getByText(/Target words found · 2\/3/).waitFor();
    await widths();
    await page.goto(origin+'/settings');
    const pilot = page.getByRole('checkbox',{name:'Enable on this browser'});
    await pilot.check();
    const download = page.waitForEvent('download');
    await button(/^Download history$/).click();
    const file = await download;
    const data = JSON.parse(require('node:fs').readFileSync(await file.path(),'utf8'));
    assert.equal(data.owner,id);
    assert.equal(data.mistakes[0].resolved,true);
    assert.equal(data.quizzes[0].answers.length,3);
    const upload = value => page.getByLabel('History file',{exact:true}).setInputFiles({
      name:'history.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))
    });
    await upload({...data,owner:'other'});
    await page.getByText(/Could not complete this action/).waitFor();
    assert.equal(await button(/Restore local archive/).count(),0);
    for (let n=0;n<2;n++) {
      await upload(data);
      await button(/Restore local archive/).click();
      await page.getByText(/Local archive updated/).waitFor();
      await page.getByText(/On this browser · 1 quiz results · 1 mistakes/).waitFor();
    }
    await page.reload();
    await page.getByText(/On this browser · 1 quiz results · 1 mistakes/).waitFor();
    await page.locator('#reliability summary').filter({hasText:/Mistakes/}).click();
    await page.getByText('mitigete',{exact:true}).waitFor();
    await widths();
    await button(/Remove local archive/).click();
    await button(/Confirm removal/).click();
    await page.getByText(/On this browser ·/).waitFor({state:'detached'});
    await pilot.uncheck();
    await button(/^Download history$/).waitFor({state:'hidden'});
    console.log('History export, owner isolation, repeated restore, reload, local removal and pilot opt-out passed.');
    assert.deepEqual(errors,[]);
    assert.deepEqual(writes,[]);
    console.log('Sample quiz, editable quality report, weekly report, reading and writing passed at four widths without writes.');
  } catch (e) {
    console.error(page.url(),errors,writes,(await page.locator('body').innerText()).slice(-650));
    throw e;
  } finally { await browser.close(); }
}
test().catch(e=>{console.error(e);process.exitCode=1;});
