import asyncio, json, time
from pathlib import Path
from playwright.async_api import async_playwright

OUT = Path('/home/oai/share/bingo-olyphia/test-results')
OUT.mkdir(exist_ok=True)

stub = r'''
(() => {
  const handlers = {};
  const colors=['green','pink','yellow','purple','blue'];
  const card=Array.from({length:25},(_,i)=>({id:`${Math.floor(i/5)}-${i%5}`,color:colors[(i+Math.floor(i/5))%5],marked:false}));
  window.__handlers=handlers;
  window.__mockCard=card;
  window.io=()=>({
    on(name,cb){handlers[name]=cb;if(name==='connect')setTimeout(cb,10)},
    emit(name,payload,cb){
      if(name==='player:join') cb({ok:true,playerId:'player_test',player:{id:'player_test',name:payload.name,card,hasSubmitted:false,lastResult:null,canMark:false,bingo:false}});
      else if(name==='host:login') cb({ok:true,durations:{answer:30,result:7,mark:30}});
      else if(cb) cb({ok:true});
    }
  });
})();
'''

async def main():
    errors=[]
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True, executable_path='/opt/pw-browsers/chromium-1228/chrome-linux64/chrome')

        mobile=await browser.new_page(viewport={'width':390,'height':844}, device_scale_factor=1)
        mobile.on('pageerror', lambda e: errors.append(f'mobile pageerror: {e}'))
        await mobile.add_init_script(stub)
        await mobile.goto('http://127.0.0.1:8123/', wait_until='networkidle')
        await mobile.fill('#playerName','Mobiele Tester')
        await mobile.click('#joinButton')
        overflow=await mobile.evaluate('document.documentElement.scrollWidth > innerWidth')
        assert not overflow, 'Mobiele startpagina heeft horizontale overflow'
        await mobile.screenshot(path=OUT/'mobile-card.png', full_page=True)
        state={'phase':'answer','phaseEndsAt':int(time.time()*1000)+30000,'round':{'id':'round1','number':1,'color':'purple','level':'beginner','question':'Uit welk decennium komt dit nummer?','answerMode':'decade','correctAnswer':None,'track':None},'counts':{'players':12,'answered':3,'correct':0,'wrong':0,'missing':9},'wrongAnswers':[],'winners':[]}
        await mobile.evaluate('(s)=>window.__handlers["game:state"](s)',state)
        await mobile.evaluate('(p)=>window.__handlers["player:state"](p)',{'id':'player_test','name':'Mobiele Tester','card':await mobile.evaluate('window.__mockCard'),'hasSubmitted':False,'lastResult':None,'canMark':False,'bingo':False})
        await mobile.wait_for_timeout(150)
        assert await mobile.locator('#answerScreen').is_visible()
        overflow=await mobile.evaluate('document.documentElement.scrollWidth > innerWidth')
        if overflow:
            details=await mobile.evaluate('() => ({innerWidth, scrollWidth: document.documentElement.scrollWidth, wide: [...document.querySelectorAll("*")].map(e => { const r=e.getBoundingClientRect(); return {tag:e.tagName,id:e.id,cls:String(e.className),left:r.left,right:r.right,width:r.width}; }).filter(r => r.right > innerWidth + 1 || r.left < -1).slice(0,20)})')
            raise AssertionError(f'Mobiel antwoordscherm heeft horizontale overflow: {details}')
        await mobile.screenshot(path=OUT/'mobile-answer-purple.png', full_page=True)

        host=await browser.new_page(viewport={'width':1440,'height':1000})
        host.on('pageerror', lambda e: errors.append(f'host pageerror: {e}'))
        await host.add_init_script(stub)
        await host.goto('http://127.0.0.1:8123/?view=host', wait_until='networkidle')
        await host.fill('#hostPin','test')
        await host.click('#hostLoginButton')
        await host.click('#demoTrack')
        await host.click('[data-color="green"]')
        await host.screenshot(path=OUT/'quizmaster.png', full_page=True)

        screen=await browser.new_page(viewport={'width':1600,'height':900})
        screen.on('pageerror', lambda e: errors.append(f'screen pageerror: {e}'))
        await screen.add_init_script(stub)
        await screen.goto('http://127.0.0.1:8123/?view=screen', wait_until='networkidle')
        result={'phase':'result','phaseEndsAt':int(time.time()*1000)+30000,'round':{'id':'round1','number':1,'color':'green','level':'beginner','question':'Hoor je een groep of een soloartiest?','answerMode':'groupSolo','correctAnswer':'Groep','track':{'artist':'ABBA','title':'Dancing Queen','year':1976,'image':''}},'counts':{'players':50,'answered':46,'correct':31,'wrong':15,'missing':4},'wrongAnswers':[{'answer':'Soloartiest','count':15}],'winners':[]}
        await screen.evaluate('(s)=>window.__handlers["game:state"](s)',result)
        await screen.wait_for_timeout(100)
        await screen.screenshot(path=OUT/'presentation-result.png', full_page=True)
        assert await screen.locator('#screenResult').is_visible()
        await browser.close()
    if errors:
        raise AssertionError('\n'.join(errors))
    print(json.dumps({'ok':True,'screenshots':[str(p) for p in OUT.glob('*.png')]},indent=2))

asyncio.run(main())
