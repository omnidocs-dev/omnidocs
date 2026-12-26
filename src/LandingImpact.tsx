import {useState} from 'react';
import {ArrowRight,Database,HardDrives,Queue,TreeStructure} from '@phosphor-icons/react';
import {dependents,type Edge} from '../shared/knowledge';

const changes=[
 {name:'Commerce DB',Icon:Database,change:'Rename orders.totalAmount',owner:'Data platform',review:'Check the order query and the amount returned by the checkout API.'},
 {name:'Backend API',Icon:HardDrives,change:'Change the checkout response',owner:'Checkout',review:'Check the confirmation screen and the mobile receipt before removing a response field.'},
 {name:'Order events',Icon:Queue,change:'Remove orderId from OrderPlaced',owner:'Fulfillment',review:'Review the event schema with the teams that ship orders and send receipts.'}
];
const edges:Edge[]=[
 ['Backend API','Commerce DB'],['Web Storefront','Backend API'],['Mobile app','Backend API'],
 ['Shipping worker','Order events'],['Receipt service','Order events'],['Support portal','Receipt service']
].map(([from,to])=>({from,to,kind:'dependency',label:'Depends on'}));

export function ImpactExample(){
 const [choice,select]=useState(1);
 const current=changes[choice];
 const callers=dependents(edges,current.name);
 const groups=[...new Set(callers.values())].map(distance=>({
  distance,names:[...callers].filter(([,hops])=>hops===distance).map(([name])=>name)
 }));
 return <section id="od-impact" aria-labelledby="od-impact-title">
  <div className="od-wrap">
   <div className="od-flow-intro">
    <h2 id="od-impact-title">Who depends on this change?</h2>
    <p>Select a change to compare direct callers with services further along the dependency chain.</p>
    <div className="od-steps">{changes.map(({Icon,name,change},i)=><button key={name} aria-pressed={choice===i} onClick={()=>select(i)}>
     <Icon size={24} weight="duotone"/>{change}<ArrowRight size={20}/>
    </button>)}</div>
   </div>
   <div className="od-inspect" aria-live="polite">
    <div className="od-bar"><TreeStructure size={22}/>Impact analysis <span>/</span><small>{callers.size} dependents</small></div>
    <div className="od-impact-tree">
     <strong><current.Icon size={22}/>{current.name}</strong>
     {groups.map(({distance,names})=><div key={distance}>
      <small>{distance===1?'Direct callers':distance+' hops away'}</small>
      <div>{names.map(name=><b key={name}>{name}</b>)}</div>
     </div>)}
    </div>
    <div className="od-fields"><h3>Review with {current.owner}</h3><p>{current.review}</p></div>
   </div>
  </div>
 </section>;
}
