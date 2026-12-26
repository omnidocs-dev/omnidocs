import {File,FileArchive,FileImage,FilePdf,FileText,GearSix,Key,FileAudio,FileVideo,Database} from '@phosphor-icons/react';
import catalog from './assets/devicon/catalog.json';

const glyphs=new Map(catalog.map(g=>[g.name,g.code]));
const types=new Map<string,[string,string,string]>();
function add(extensions:string,language:string,icon:string,color:string){
 for(const ext of extensions.split(' '))types.set(ext,[language,icon,color]);
}
add('ts mts cts','typescript','typescript','#2877bc');
add('tsx','typescript','react','#2776b8');
add('jsx','javascript','react','#009bb3');
add('js cjs mjs','javascript','javascript','#c49705');
add('py pyw pyi','python','python','#3776ab');
add('rs','rust','rust','#bd562b');
add('go','go','go','#039bb4');
add('java','java','java','#df482f');
add('cs','csharp','csharp','#7b4da6');
add('c h','c','c','#467fb2');
add('cc cpp cxx hpp','cpp','cplusplus','#4271bc');
add('swift','swift','swift','#df5729');
add('kt kts','kotlin','kotlin','#8660d2');
add('php','php','php','#7672b1');
add('rb','ruby','ruby','#c34140');
add('vue','html','vuejs','#34a178');
add('html htm','html','html5','#df5529');
add('css','css','css3','#297bbe');
add('sass scss','scss','sass','#c96195');
add('json jsonc jsonl','json','json','#bd8a18');
add('package.json package-lock.json','json','npm','#c74642');
add('md mdx markdown','markdown','markdown','#4984b4');
add('yml yaml','yaml','yaml','#c44c51');
add('toml','ini','toml','#aa6552');
add('dockerfile containerfile','dockerfile','docker','#2189d5');
add('sql','sql','postgresql','#467eac');
add('sh zsh bash','shell','bash','#579957');
add('gitignore gitmodules gitattributes','plaintext','git','#e2583a');
add('png jpg jpeg webp svg ico gif bmp avif','plaintext','image','#a365c0');
add('pdf','plaintext','pdf','#ce4138');
add('zip tar gz rar 7z bz2 xz','plaintext','archive','#ac7b30');
add('mp3 wav ogg flac','plaintext','audio','#c65a99');
add('mp4 webm mov avi','plaintext','video','#9e69ce');
add('env pem key crt','plaintext','key','#ae8924');
add('cfg ini conf properties lock','ini','config','#8898a8');
add('db sqlite sqlite3','plaintext','db','#5087b4');
add('txt log license readme','plaintext','text','#728398');

export function fileType(path:string){
 const name=path.split('/').pop()!.toLowerCase();
 const ext=name.split('.').pop()!;
 const key=name.startsWith('dockerfile.')?'dockerfile':name.startsWith('.env.')?'env':name;
 const [language,icon,color]=types.get(key)??types.get(ext)??['plaintext','file','#84909b'];
 return {language:ext==='svg'?'xml':language,icon,color};
}
const fallback:Record<string,typeof File>={image:FileImage,archive:FileArchive,text:FileText,pdf:FilePdf,config:GearSix,key:Key,video:FileVideo,audio:FileAudio,db:Database};
export function RepoFileIcon({path}:{path:string}){
 const {icon,color}=fileType(path),code=glyphs.get(icon),Icon=fallback[icon]??File;
 return code?<i aria-hidden="true" className="technology-devicon" style={{color,fontSize:17,fontStyle:'normal',width:17}}>{String.fromCodePoint(code)}</i>:<Icon size={17} color={color} weight="duotone" aria-hidden="true"/>;
}
