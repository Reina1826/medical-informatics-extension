import {initial,reduce,ready} from "./model.mjs";
const get=id=>document.getElementById(id);
let state=initial();
function render(message){
 get("patient").textContent=state.reading ? [state.reading.name,"證件："+state.reading.identity,"卡號："+state.reading.card].join("\n") : "未取得可核對的測試病人";
 get("confirm").disabled=!state.reading||state.confirmed;
 get("exam").disabled=!state.confirmed;
 get("exam").value=state.exam;
 get("series").disabled=!state.exam;
 get("series").value=state.series;
 get("submit").disabled=!ready(state);
 get("status").textContent=message || (state.submitted?"模擬已確認；沒有送出資料或寫入 PACS。":state.confirmed?"請選擇檢查和影像組別。":"請先核對測試病人。");
}
const dispatch=(action,message)=>{state=reduce(state,action);render(message)};
get("scan").onclick=()=>dispatch({type:"scan",valid:true},"已模擬辨識，請核對測試病人。");
get("blur").onclick=()=>dispatch({type:"scan",valid:false},"模擬辨識失敗：資料不足，請重掃；禁止補傳。");
get("confirm").onclick=()=>dispatch({type:"confirm"});
get("exam").onchange=e=>dispatch({type:"exam",value:e.target.value});
get("series").onchange=e=>dispatch({type:"series",value:e.target.value});
get("submit").onclick=()=>dispatch({type:"submit"},"已模擬確認 "+get("exam").selectedOptions[0].text+" / "+get("series").selectedOptions[0].text+"；未寫入 PACS。");
get("reset").onclick=()=>dispatch({type:"reset"});
render();
