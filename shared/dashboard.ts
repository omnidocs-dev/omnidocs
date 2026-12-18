export type DashboardItem={
 kind:'page'|'model'|'draft'|'review'|'proposal';
 title:string;space:string;href:string;updated:number;actor?:string;
};
export type DashboardDay={start:number;pages:number;models:number};
export type Dashboard={
 days:DashboardDay[];
 feeds:Record<'recent'|'drafts'|'reviews'|'watching',{total:number;items:DashboardItem[]}>;
};
