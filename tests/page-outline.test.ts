import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Outline} from '../src/PageOutline.tsx';
import type {PageItem} from '../shared/pages.ts';

const page:PageItem={id:'overview',title:'Overview',role:'editor',parent:null,updated:0,version:1,refs:[],archived:false};
const pages=[page,{...page,id:'child',title:'راهنما',parent:page.id,role:'viewer' as const}];
function render(root:boolean,disabled=false){
 return renderToStaticMarkup(createElement(Outline,{pages,space:'sample',current:'',root,compact:true,disabled}));
}
test('Studio exposes Pages, search and descendants, respecting per-page write access',()=>{
 const html=render(true);
 assert(html.includes('href="#/space/sample/pages"'));
 assert(html.includes('Find a page'));
 assert(html.includes('href="#/space/sample/pages/new"'));
 assert(html.includes('href="#/space/sample/pages/new/overview"'));
 assert(html.includes('href="#/space/sample/pages/child"'));
 assert(html.includes('راهنما'));
 assert(!html.includes('/new/child'));
 assert(!render(false).includes('href="#/space/sample/pages/new"'));
 assert(render(true,true).includes('inert='));
});
