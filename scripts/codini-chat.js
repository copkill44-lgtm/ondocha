// Chat stays in memory. No API keys or conversation storage in the browser.
let codiniChatHistory=[],codiniChatBusy=false,codiniChatController=null,codiniChatRequest=0,codiniChatOwner=null;
function chatNode(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function chatMessage(role,text){
 const n=chatNode('div','codini-message '+role,text);
 document.getElementById('codiniChatMessages').append(n);
 n.scrollIntoView({block:'nearest',behavior:motionReductionEnabled()?'auto':'smooth'});
 return n;
}
function toggleCodiniChat(force){
 const panel=document.getElementById('codiniChatPanel'),open=typeof force==='boolean'?force:panel.hidden;
 panel.hidden=!open;
 document.getElementById('codiniChatLauncher').setAttribute('aria-expanded',String(open));
 if(open)document.getElementById('codiniChatInput').focus();
 else document.getElementById('codiniChatLauncher').focus({preventScroll:true});
}
function resetCodiniChat(){
 codiniChatRequest++;codiniChatController?.abort();codiniChatController=null;codiniChatBusy=false;codiniChatHistory=[];
 document.getElementById('codiniChatSend').disabled=false;
 document.getElementById('codiniChatInput').disabled=false;
 document.getElementById('codiniChatInput').value='';
 document.getElementById('codiniChatLogin').hidden=true;
 document.getElementById('codiniChatStatus').textContent='';
 document.getElementById('codiniChatMessages').replaceChildren();
 chatMessage('assistant','안녕! 코디니예요 ☁ 오늘 입을 옷이나 색 조합이 고민이라면 물어봐 주세요.');
}
function codiniChatAuthChanged(){
 const owner=currentAuthUser?.id||null;
 if(owner!==codiniChatOwner){codiniChatOwner=owner;if(document.getElementById('codiniChatMessages'))resetCodiniChat();}
}
function codiniChatContext(){
 const outfit=typeof looks!=='undefined'?looks[selected]:null;
 const safe=value=>String(value||'').slice(0,100);
 return {
  temperature:typeof weatherTemp==='number'&&Number.isFinite(weatherTemp)?weatherTemp:null,
  outfit:outfit?{top:safe(outfit.top?.[0]),bottom:safe(outfit.onepiece?.[0]||outfit.bottom?.[0]),outerwear:safe(outfit.outerwear),shoes:safe(outfit.shoes?.[0]),accessory:safe(outfit.accessory)}:null
 };
}
// Weather is already public in the weather card; answer from that data without a model call.
function codiniWeatherReply(text){
 const weatherQuestion=/날씨|기온|온도|몇\s*도|습도|습해|습하|건조해|풍속|바람|비\s*(?:가|와|오|올)|눈\s*(?:이|와|오|올)|우산|\b(?:weather|temperature|humid(?:ity)?|wind(?:y)?|rain(?:ing|y)?|snow(?:ing|y)?|umbrella)\b/i.test(text);
 const outfitQuestion=/뭘.*입|뭐.*입|옷|코디|차림|셔츠|바지|겉옷|what.*wear|outfit|clothes|jacket/i.test(text.replace(/코디니/g,''));
 if(!weatherQuestion||outfitQuestion)return null;
 const en=typeof uiLanguage==='string'&&uiLanguage==='en';
 if(/내일|모레|주말|다음|어제|이번 주|이번주|예보|tomorrow|yesterday|weekend|next|forecast/i.test(text))return en
  ? 'I can share the current weather for the location selected in the weather card. Forecasts and past weather are not connected yet.'
  : '지금은 날씨 카드에 선택된 지역의 현재 날씨를 알려드릴 수 있어요. 내일이나 주말 예보·지난 날씨는 아직 연결되지 않았어요.';
 const ready=typeof weatherTemp==='number'&&Number.isFinite(weatherTemp);
 if(!ready)return en
  ? 'The weather has not loaded yet. Select a location in the weather card or press its refresh button, then ask me again.'
  : '아직 날씨 정보를 불러오지 못했어요. 날씨 카드에서 지역을 선택하거나 새로고침한 뒤 다시 물어봐 주세요.';
 const title=document.getElementById('skyTitle')?.textContent?.trim();
 const detail=document.getElementById('skyDetail')?.textContent?.trim();
 const source=document.getElementById('weatherBadge')?.textContent?.trim();
 const location=typeof city==='string'?city:'';
 const summary=title||[location,weatherTemp+'°C'].filter(Boolean).join(' ');
 return (en?'Here is the current weather shown for the selected location: ':'현재 사이트에 선택된 지역 기준으로 알려드릴게요. ')+summary+
  (detail?' · '+detail:'')+(source?' ('+source+')':'')+'. '+
  (en?'To check another location, change it in the weather card.':'다른 지역은 날씨 카드에서 변경하면 확인할 수 있어요.');
}
async function sendCodiniChat(event){
 event.preventDefault();
 if(codiniChatBusy)return;
 const input=document.getElementById('codiniChatInput'),status=document.getElementById('codiniChatStatus');
 const text=input.value.trim();
 if(!text)return;
 if([...text].length>1000){status.textContent='질문은 1,000자 이내로 입력해 주세요.';return;}
 const weatherReply=codiniWeatherReply(text);
 if(weatherReply!==null){
  chatMessage('user',text);chatMessage('assistant',weatherReply);
  codiniChatHistory.push({role:'user',content:text},{role:'assistant',content:weatherReply});
  codiniChatHistory=codiniChatHistory.slice(-10);
  input.value='';status.textContent='';document.getElementById('codiniChatLogin').hidden=true;
  return;
 }
 if(!currentAuthUser||!supabaseClient){status.textContent='로그인하면 코디니와 AI 채팅을 할 수 있어요.';document.getElementById('codiniChatLogin').hidden=false;return;}
 document.getElementById('codiniChatLogin').hidden=true;
 const owner=currentAuthUser.id,request=++codiniChatRequest;
 codiniChatBusy=true;input.value='';input.disabled=true;document.getElementById('codiniChatSend').disabled=true;
 chatMessage('user',text);status.textContent='코디니가 답변을 생각하고 있어요…';
 const controller=new AbortController();codiniChatController=controller;
 const timer=setTimeout(()=>controller.abort(),40000);
 try{
  const {data,error}=await supabaseClient.auth.getSession();
  if(error||!data.session)throw Error('로그인 상태를 확인하고 다시 시도해 주세요.');
  const response=await fetch(SUPABASE_URL+'/functions/v1/smooth-endpoint',{
   method:'POST',signal:controller.signal,
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token,apikey:SUPABASE_PUBLISHABLE_KEY},
   body:JSON.stringify({language:typeof uiLanguage==='string'?uiLanguage:'ko',messages:[...codiniChatHistory.slice(-10),{role:'user',content:text}],context:codiniChatContext()})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok){
   if(response.status===404)throw Error('AI 채팅 연결을 준비 중이에요. 연결이 완료되면 대화할 수 있어요.');
   throw Error(result.error||'AI 연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요.');
  }
  if(typeof result.reply!=='string'||!result.reply.trim())throw Error('답변을 받지 못했어요. 다시 시도해 주세요.');
  if(request!==codiniChatRequest||currentAuthUser?.id!==owner)return;
  codiniChatHistory.push({role:'user',content:text},{role:'assistant',content:result.reply});
  codiniChatHistory=codiniChatHistory.slice(-10);
  chatMessage('assistant',result.reply.slice(0,6000));status.textContent='';
 }catch(error){
  if(request!==codiniChatRequest||currentAuthUser?.id!==owner)return;
  status.textContent=error.name==='AbortError'?'답변이 지연되고 있어요. 잠시 후 다시 보내 주세요.':error instanceof TypeError?'AI 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.':error.message;
  input.value=text;
 }finally{
  clearTimeout(timer);
  if(request===codiniChatRequest){codiniChatBusy=false;codiniChatController=null;input.disabled=false;document.getElementById('codiniChatSend').disabled=false;}
 }
}
function mountCodiniChat(){
 const root=chatNode('aside','codini-chat');root.id='codiniChat';root.hidden=true;
 root.innerHTML='<section id="codiniChatPanel" class="codini-chat-panel" role="dialog" aria-labelledby="codiniChatTitle" hidden><header class="codini-chat-head"><div><strong id="codiniChatTitle">코디니와 이야기하기</strong><span>나의 AI 코디 친구</span></div><button type="button" id="codiniChatReset" aria-label="새 대화">↻</button><button type="button" id="codiniChatClose" aria-label="채팅 닫기">×</button></header><div id="codiniChatMessages" class="codini-chat-messages" role="log" aria-live="polite" aria-relevant="additions"></div><div class="codini-chat-suggestions"><button type="button">지금 날씨랑 습도는?</button><button type="button">오늘 날씨에 뭘 입을까?</button><button type="button">이 코디 색 조합은 어때?</button></div><p id="codiniChatStatus" class="codini-chat-status" role="status"></p><button type="button" id="codiniChatLogin" class="codini-chat-login" hidden>로그인하고 대화하기</button><form id="codiniChatForm" class="codini-chat-form"><label class="codini-chat-sr" for="codiniChatInput">코디니에게 질문</label><input id="codiniChatInput" maxlength="1000" placeholder="코디니에게 물어보세요" autocomplete="off" required><button type="submit" id="codiniChatSend" aria-label="질문 보내기">↑</button></form><p class="codini-chat-note">질문과 선택한 코디·기온을 AI에 보내요. 답변은 참고용이에요.</p></section><button type="button" id="codiniChatLauncher" class="codini-chat-launcher" aria-expanded="false" aria-controls="codiniChatPanel"><span>코디니에게 물어봐요</span><img src="assets/images/mascots/onboarding-curious.png" alt="코디니 채팅 열기" width="68" height="68"></button>';
 document.body.append(root);
 document.getElementById('codiniChatLauncher').onclick=()=>toggleCodiniChat();
 document.getElementById('codiniChatClose').onclick=()=>toggleCodiniChat(false);
 document.getElementById('codiniChatReset').onclick=()=>{resetCodiniChat();document.getElementById('codiniChatInput').value='';};
 document.getElementById('codiniChatForm').onsubmit=sendCodiniChat;
 document.getElementById('codiniChatLogin').onclick=()=>{toggleCodiniChat(false);openEmailAuth('loginView');};
 root.querySelectorAll('.codini-chat-suggestions button').forEach(button=>button.onclick=()=>{document.getElementById('codiniChatInput').value=button.textContent;document.getElementById('codiniChatInput').focus();});
 root.addEventListener('keydown',event=>{if(event.key==='Escape'&&!document.getElementById('codiniChatPanel').hidden){event.preventDefault();toggleCodiniChat(false);}});
 const preference=document.getElementById('hideCodini');
 const key='codini-chat-hidden';
 try { preference.checked=localStorage.getItem(key)==='1'; } catch {}
 const hide=chatNode('button','codini-chat-hide','×');
 hide.type='button';
 hide.title='코디니 숨기기';
 hide.setAttribute('aria-label',hide.title);
 root.append(hide);
 preference.onchange=()=>{
  if(preference.checked && !document.getElementById('codiniChatPanel').hidden)toggleCodiniChat(false);
  try { localStorage.setItem(key,preference.checked?'1':'0'); } catch {}
  visibility();
 };
 hide.onclick=()=>{
  preference.click();
  toast('설정 → 화면에서 코디니를 다시 표시할 수 있어요.');
 };
 const visibility=()=>{
  const overlays=['welcome','onboarding','accountFlow','characterSetup','characterPraise'];
  root.hidden=preference.checked||getComputedStyle(document.getElementById('app')).display==='none'||overlays.some(id=>{const n=document.getElementById(id);return n&&getComputedStyle(n).display!=='none'&&n.getAttribute('aria-hidden')!=='true';});
 };
 window.addEventListener('ondocha-settings-restored',()=>{
  preference.checked=localStorage.getItem(key)==='1';
  if(!document.getElementById('codiniChatPanel').hidden)toggleCodiniChat(false);
  visibility();
 });
 const observer=new MutationObserver(visibility);
 ['app','welcome','onboarding','accountFlow','characterSetup','characterPraise'].forEach(id=>{const n=document.getElementById(id);if(n)observer.observe(n,{attributes:true,attributeFilter:['style','class','aria-hidden']});});
 visibility();resetCodiniChat();
}
window.addEventListener('pagehide',()=>codiniChatController?.abort());
mountCodiniChat();
