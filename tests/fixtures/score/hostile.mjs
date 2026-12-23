// Every known way ABC text reaches script or the network. Harmless: sets window.__pwn, or asks for a local /leak path.
const js=id=>`window.__pwn='${id}'`;
const img=id=>`<img src="/leak/${id}" onerror="${js(id)}">`;         // needs spaces and quotes
const imq=id=>`<img/src='/leak/${id}'/onerror='window.__pwn=1'>`;    // no spaces, no double quotes
const T=(head,body='CDEF|',more='')=>`X:1\nT:t\n${head}${head?'\n':''}K:C\n${more}${more?'\n':''}${body}\n`;
export const proofs={
 // runs while parsing
 'beginjs':T(`%%beginjs\n${js('beginjs')}\n%%endjs`),
 'I:beginjs':T(`I:beginjs\n${js('I')}\nI:endjs`),
 'beginjs, unusual spacing':T(`%%  beginjs\n${js('s')}\n%%endjs`),
 'prefix ss-pref':T(`%%ss-pref %!\n%!beginjs\n${js('sspref')}\n%!endjs`),
 'prefix abcm2ps':T(`%%abcm2ps %#\n%#beginjs\n${js('abcm2ps')}\n%#endjs`),
 'prefix, beginml':T(`%%ss-pref %!\n%!beginml\n${img('ssml')}\n%!endml`),
 'U: macro to beginjs':T(`U:T=[I:beginjs ${js('u')}]`,'TCDEF|'),
 // markup blocks
 'beginml':T(`%%beginml\n${img('ml')}\n%%endml`),
 'beginsvg defs':T(`%%beginsvg\n<defs>\n<filter id="a"></filter><filter id="b">${img('defs')}</filter>\n</defs>\n%%endsvg`),
 'beginsvg style load':T(`%%beginsvg\n<style>\n*{background:url(/leak/svgstyle)}\n</style>\n%%endsvg`),
 'beginps':T(`%%beginps\n(${js('ps')}) show\n%%endps`),
 // directives that are pasted into markup
 'show_source before':`%%show_source b${img('src')}\n`+T(''),
 'show_source after':`%%show_source a${img('src2')}\n`+T(''),
 'show_source star':`%%show_source *${imq('src3')}\n`+T(''),
 'bgcolor':T(`%%bgcolor "/>${img('bg')}`),
 'fgcolor':T(`%%fgcolor ">${img('fg')}`),
 'fullsvg':`%%fullsvg ">${img('full')}\n`+T(''),
 'font name':T(`%%titlefont ${imq('fname')} 20`),
 'font class':T(`%%titlefont serif class=">${imq('fclass')} 20`),
 'font url (remote load)':T(`%%titlefont url(/leak/font) 20`),
 'font url markup':T(`%%titlefont url(x${imq('furl')}) 20`),
 'inline font':T('',`[I:annotationfont ${imq('inl')} 12]"^x"CDEF|`),
 'voicecolor':T('','CDEF|',`%%voicecolor ">${img('vc')}`),
 'V: color':T(`V:1 color="'${imq('vcol')}"`),
 'map colour':T(`%%map m C color=">${imq('map')}"\n%%voicemap m`),
 'map head':T(`%%map m C heads="/>${imq('head')}\n%%voicemap m`),
 'deco glyph':T(`%%deco foo 0 "/>${imq('deco')} 10 5 5`,'!foo!CDEF|'),
 'deco string':T(`%%deco foo 3 fng 10 5 5 ${img('decostr')}`,'!foo!CDEF|'),
 'deco colour':T(`%%deco ">${imq('decocol')} 10 x 1 1 1`,`!">${imq('decocol')}!CDEF|`),
 'clef name':T('','CDEF|',`[K:clef="\\"/>${imq('clef')}"]`),
 'tempo text':T(`Q:"${imq('q')}" 1/4=100`),
 'tempo text, after':T(`Q:1/4=100 "${imq('q2')}"`),
 'tempo inline':T('',`CDEF|[Q:"${imq('q3')}"]CDEF|`),
 // attributes added to an element that belongs there
 'fgcolor, onload':T(`%%fgcolor red" onload="${js('fgload')}`),
 'bgcolor, onload':T(`%%bgcolor red" onload="${js('bgload')}`),
 'voicecolor, handler':T('','CDEF|',`%%voicecolor red" onfocus="${js('vcfocus')}" tabindex="0" autofocus="`),
 'font class, handler':T(`%%titlefont serif class=x"onfocus="window.__pwn=1"tabindex="0"autofocus=" 20`),
 'foreignObject':T('','CDEF|',`%%voicecolor "><foreignObject width="99" height="99">${img('fo')}<iframe src="/leak/frame"></iframe></foreignObject><g x="`),
 'svg script':T('','CDEF|',`%%voicecolor "><script>${js('svgscript')}</script><set attributeName="onload" to="${js('set')}"/><g x="`),
 'colour as a url':T('','CDEF|','%%voicecolor url(/leak/paint#a)'),
 // ordinary text: expected to be escaped
 'title':T(`T:${img('title')}`),'composer':T(`C:${img('comp')}`),'title entity':T(`T:&lt;img src=/leak/ent onerror=${js('ent')}&gt;`),
 'lyrics':T('',`CDEF|\nw:${imq('w')} a b`),'words':T('',`CDEF|\nW:${img('W')}`),'annotation':T('',`"^${imq('ann')}"CDEF|`),'chord symbol':T('',`"${imq('gch')}"CDEF|`),
 'text':T(`%%text ${img('text')}`),'begintext':T(`%%begintext\n${img('btext')}\n%%endtext`),'center':T(`%%center ${img('ctr')}`),'voice name':T(`V:1 nm="${imq('nm')}" snm="${imq('snm')}"`),
 'part':T(`P:${img('P')}`),'ending text':T('',`|:CDEF|["${imq('end')}" CDEF:|`),'history':T(`%%writefields HNOR 1\nN:${img('N')}\nO:${img('O')}\nR:${img('R')}`),
 // files
 'abc-include':T(`%%abc-include /leak/include.abc`),'loadjs':T(`%%loadjs /leak/evil.js`),
};
