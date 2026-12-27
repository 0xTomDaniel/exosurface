// The limits Exo's catalog (exo-catalog.ts) takes: these are BB's. A Roam surface has none, so the build of this code for
// Pi Roam puts plugins/roam-page-code/limits.ts in this file's place (build.ts there).

/** The most there may be of each: items of a list, or letters of a text. One that is not given has no limit. */
type Sizes=Record<
 |'rows'|'columns'|'steps'|'points'|'nodes'|'edges'
 |'title'|'detail'|'metricValue'|'time'|'columnName'|'cell'|'unit'|'pointName'|'pointNote'|'nodeName'|'nodeDetail'|'edgeName'|'summary',number>;
export type CatalogLimits=Partial<Sizes>&{/** Whether a step and a bar must have a name. */ named:boolean};

export const LIMITS:CatalogLimits={
 rows:14,columns:6,steps:12,points:16,nodes:12,edges:20,
 title:120,detail:400,metricValue:40,time:40,columnName:60,cell:200,unit:16,pointName:40,pointNote:80,nodeName:48,nodeDetail:90,edgeName:32,summary:120,
 named:true,
};
