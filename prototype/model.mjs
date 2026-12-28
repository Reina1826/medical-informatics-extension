// All identity fields and examination labels are fabricated test fixtures.
export const demoPatient = Object.freeze({ name:"測試病人 A", identity:"DEMO-***-001", card:"DEMO-***-001" });
export const initial = () => ({reading:null, confirmed:false, exam:"", series:"", submitted:false});
export function reduce(state,action){
 switch(action.type){
 case "reset": return initial();
 case "scan": return {...initial(),reading:action.valid ? demoPatient : null};
 case "confirm": return state.reading ? {...state,confirmed:true} : state;
 case "exam": return state.confirmed && ["exam-a","exam-b",""].includes(action.value) ? {...state,exam:action.value,series:"",submitted:false}:state;
 case "series": return state.confirmed && state.exam && ["front","side",""].includes(action.value)?{...state,series:action.value,submitted:false}:state;
 case "submit": return ready(state)?{...state,submitted:true}:state;
 default:return state;
 }
}
export const ready = state => Boolean(state.reading && state.confirmed && state.exam && state.series && !state.submitted);
