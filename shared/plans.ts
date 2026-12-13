export const kinds=['organization','project','space'] as const;
export type ResourceKind=typeof kinds[number];
export type Plan={id:string;name:string}&Record<ResourceKind,number|null>;
export const freePlan:Plan={id:'free',name:'Free',organization:1,project:2,space:3};
export const initialPlans:Plan[]=[
 freePlan,
 {id:'basic',name:'Basic',organization:3,project:10,space:20},
 {id:'pro',name:'Pro',organization:10,project:50,space:100},
 {id:'enterprise',name:'Enterprise',organization:null,project:null,space:null},
 {...freePlan,id:'custom',name:'Custom'},
];
export const resourceUnits={
 organization:{singular:'organization',plural:'organizations'},
 project:{singular:'project',plural:'projects'},
 space:{singular:'workspace',plural:'workspaces'},
};

export function quota(plan:Plan,owned:Record<ResourceKind,number>){
 const excess=kinds.find(kind=>owned[kind]>(plan[kind]??Infinity));
 function remaining(kind:ResourceKind){
  return excess?0:(plan[kind]??Infinity)-owned[kind];
 }
 function message(requested:ResourceKind){
  const kind=excess??requested,limit=plan[kind];
  const unit=limit===1?resourceUnits[kind].singular:resourceUnits[kind].plural;
  return `The ${plan.name} plan allows ${limit} ${unit} per account.`+
   (excess?' You are over this limit. Existing resources remain editable, but you cannot add new ones.':'');
 }
 return {remaining:{organization:remaining('organization'),project:remaining('project'),space:remaining('space')},message,excess};
}
