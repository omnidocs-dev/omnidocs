export type AnalyticsSettings={
 clarity:{enabled:boolean;projectId:string};
 google:{enabled:boolean;measurementId:string};
 matomo:{enabled:boolean;url:string;siteId:string};
};
export type PublicAnalytics={clarity?:string;google?:string;matomo?:{url:string;siteId:string}};
