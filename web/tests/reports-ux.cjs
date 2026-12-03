// Build web first. Uses mocked API responses and never sends real reports.
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFileSync,existsSync,statSync,mkdirSync} = require('node:fs');
const {resolve,sep,extname} = require('node:path');
const {chromium} = require('playwright');
const dist=resolve(__dirname,'../dist');
const server=createServer((req,res)=>{
  let file=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);
  if(!file.startsWith(dist+sep)){res.writeHead(403).end();return;}
  if(!existsSync(file)||statSync(file).isDirectory())file=resolve(dist,'index.html');
  res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream');
  res.end(readFileSync(file));
});

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.SRUNAL_TEST_CHROMIUM});
  try {
    const context=await browser.newContext({viewport:{width:375,height:640},isMobile:true,hasTouch:true,locale:'ru-RU'});
    await context.addInitScript(()=>{
      const listeners=new Set();
      window.__nativeBack=()=>[...listeners].forEach(fn=>fn());
      window.Telegram={WebApp:{initData:'test',initDataUnsafe:{user:{id:10,first_name:'Reporter'}},platform:'android',version:'9.1',colorScheme:'light',themeParams:{},
        isVersionAtLeast:()=>true,ready(){},expand(){},onEvent(){},offEvent(){},setHeaderColor(){},setBackgroundColor(){},setBottomBarColor(){},disableVerticalSwipes(){},enableVerticalSwipes(){},enableClosingConfirmation(){},disableClosingConfirmation(){},
        showConfirm:(_text,callback)=>callback(true),showAlert(){},
        BackButton:{show(){},hide(){},onClick:fn=>listeners.add(fn),offClick:fn=>listeners.delete(fn)},
        HapticFeedback:{impactOccurred(){},notificationOccurred(){},selectionChanged(){}},
      }};
    });
    const page=await context.newPage(),errors=[],submissions=[],sanctions=[];
    page.on('pageerror',error=>errors.push(error.message));
    let failNext=true;
    const post={id:'50',author_id:'20',author_name:'Author',body:'A publication to report',audience:'public',created_at:'2026-11-17T10:00:00Z',likes:1,comments:0,views:3,liked_by_me:false};
    const me={id:'10',public_name:'Reporter',role:'moderator',lang:'ru',theme:'light',timezone:'Asia/Qyzylorda'};
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),path=url.pathname;
      if(url.hostname==='telegram.org')return route.fulfill({contentType:'text/javascript',body:''});
      if(url.hostname!=='127.0.0.1')return route.abort();
      if(!path.startsWith('/api/'))return route.continue();
      let data;
      if(path==='/api/v1/auth/telegram')data={token:'fixture-only',me};
      else if(path==='/api/v1/me')data=me;
      else if(path==='/api/v1/config')data={bot_url:'https://t.me/srunal_bot'};
      else if(path==='/api/v1/feed'||path==='/api/v1/people/20/posts')data={posts:[post],next_before:null};
      else if(path==='/api/v1/posts/50')data=post;
      else if(path==='/api/v1/posts/51')data={...post,id:'51',author_id:me.id,author_name:me.public_name};
      else if(path.endsWith('/comments'))data={comments:[],next_before:null};
      else if(path==='/api/v1/people/20')data={id:'20',public_name:'Author',username:'author',is_me:false,friends_count:0,posts_count:1,joined_at:'2026-11-01T10:00:00Z',telegram_url:'https://t.me/author'};
      else if(path.includes('relation'))data={state:'none',version:0};
      else if(path==='/api/v1/reports'){
        submissions.push(route.request().postDataJSON());
        if(failNext){failNext=false;return route.fulfill({status:500,json:{error:{code:'temporary',message:'Try again'}}});}
        data={id:'700',state:'open'};
      } else if(path==='/api/v1/mod/reports')data={reports:[{id:'700',reporter_id:'10',target_kind:'post',target_id:'50',target_user_id:'20',target_name:'Author',category:'privacy',reason:'Private details',state:'open',created_at:post.created_at}],next_before:null};
      else if(path.startsWith('/api/v1/mod/users/')){sanctions.push({path,body:route.request().postDataJSON()});data={ok:true};}
      else return route.fulfill({status:404,json:{error:{code:'not_found',message:'Fixture'}}});
      return route.fulfill({json:data});
    });
    await page.goto(base+'/feed');
    const trigger=page.getByRole('button',{name:'Пожаловаться на публикацию',exact:true});
    const postLink=page.locator('article a[href="/posts/50"]');
    await postLink.waitFor();
    assert.equal(await trigger.count(),0,'feed must not show the report button');
    await postLink.focus();
    await page.keyboard.press('Enter');
    await trigger.waitFor();
    assert.equal(new URL(page.url()).pathname,'/posts/50');
    const icon=trigger.locator('.icon');
    assert.equal(await icon.textContent(),'report');
    const iconWidth=await icon.evaluate(async el=>{
      const style=getComputedStyle(el);
      const font=`${style.fontSize} ${style.fontFamily}`;
      await document.fonts.load(font,'report');
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.font=font;
      return Math.round(ctx.measureText(el.textContent).width);
    });
    assert.equal(iconWidth,20,'the local icon font must render a single symbol');
    const postLayout=() => page.locator('article').evaluate(el => ({
      x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight,
    }));
    const bounds=await postLayout();
    await trigger.click();
    const dialog=page.getByRole('dialog');await dialog.waitFor();
    assert.deepEqual(await postLayout(),bounds,'report must not move the post');
    assert.equal(await page.evaluate(()=>document.activeElement.tagName),'H2');
    await page.getByRole('radio',{name:'Спам и реклама',exact:true}).check();
    const field=page.getByRole('textbox');await field.fill('Details stay after an error');
    await page.getByRole('button',{name:'Отправить жалобу',exact:true}).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await field.inputValue(),'Details stay after an error');
    assert.equal(submissions.length,1);
    await page.evaluate(()=>{const button=[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Отправить жалобу');button.click();button.click();});
    await dialog.waitFor({state:'hidden'});
    assert.equal(submissions.length,2,'double click sent a duplicate');
    assert.deepEqual(submissions[1],{target_kind:'post',target_id:'50',category:'spam',reason:'Details stay after an error'});
    assert.equal(new URL(page.url()).pathname,'/posts/50');
    await trigger.click();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.equal(await trigger.evaluate(node=>document.activeElement===node),true);
    await trigger.click();await page.evaluate(()=>window.__nativeBack());await dialog.waitFor({state:'hidden'});
    assert.equal(new URL(page.url()).pathname,'/posts/50');
    await page.goto(base+'/posts/51');
    await page.getByRole('button',{name:'Удалить',exact:true}).waitFor();
    assert.equal(await trigger.count(),0,'own posts must not be reportable');
    await page.goto(base+'/people/20');
    await page.getByRole('button',{name:'Пожаловаться на пользователя',exact:true}).click();
    await dialog.waitFor();
    await page.getByRole('radio',{name:'Другая причина',exact:true}).check();
    await page.getByRole('button',{name:'Отправить жалобу',exact:true}).click();
    await page.getByRole('alert').waitFor();assert.equal(submissions.length,2);
    await page.evaluate(()=>{document.documentElement.dataset.scheme='dark';document.documentElement.dataset.themeMode='dark';});
    await page.getByRole('radio',{name:'Разглашение личных данных',exact:true}).check();
    await page.getByRole('textbox').fill('Номер телефона опубликован без согласия');
    await page.evaluate(()=>document.fonts.ready);
    const sendBox=await page.getByRole('button',{name:'Отправить жалобу',exact:true}).boundingBox();
    assert.ok(sendBox.y>=0&&sendBox.y+sendBox.height<=640,'submit hidden behind viewport');
    if(process.env.SRUNAL_REPORT_SCREENSHOT_DIR){mkdirSync(process.env.SRUNAL_REPORT_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:resolve(process.env.SRUNAL_REPORT_SCREENSHOT_DIR,'report-dark.png')});}
    await page.setViewportSize({width:375,height:420});
    await page.waitForFunction(()=>document.querySelector('dialog').getBoundingClientRect().bottom<=window.innerHeight+1);
    const shortBox=await page.getByRole('button',{name:'Отправить жалобу',exact:true}).boundingBox();
    assert.ok(shortBox.y>=0&&shortBox.y+shortBox.height<=420,'submit hidden in a reduced viewport');
    await page.evaluate(()=>window.__nativeBack());await dialog.waitFor({state:'hidden'});
    assert.equal(new URL(page.url()).pathname,'/people/20');
    await page.goto(base+'/mod');
    await Promise.all([page.waitForResponse(response=>response.url().includes('/mod/users/')&&response.request().method()==='POST'),page.getByRole('button',{name:'Предупредить',exact:true}).click()]);
    assert.equal(sanctions.length,1);assert.equal(sanctions[0].path,'/api/v1/mod/users/20/warn');assert.equal(sanctions[0].body.report_id,'700');
    assert.deepEqual(errors,[]);
    console.log('PASS: report sheet, focus, no layout shift, retry/dedup, validation, native Back, small dark screen and correct sanction author');
  } finally {await browser.close();await new Promise(done=>server.close(done));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
