"""Package the 10 translations and aligned English comparison pages for HPMOR 1–5."""
from pathlib import Path
import hashlib,json,os,shutil,sys

CODES='de es fr id it ja ko nb pt uk'.split()
CHAPTERS=[['01-%02d'%i for i in range(14)],['02-%02d'%i for i in range(14)],
          ['03-%02d'%i for i in range(1,24)],['04-%02d'%i for i in range(1,17)],
          ['5.1-%02d'%i for i in range(1,13)]+['5.2-%02d'%i for i in range(1,16)]]

def package(source,app):
    expected={f'{lang}_{key}.webp' for lang in CODES+['en'] for group in CHAPTERS for key in group}
    present={p.name for p in source.glob('*.webp')}
    if present!=expected:raise ValueError(sorted(present^expected)[:10])
    public=app/'public'
    originals={}
    catalog={}
    mapping={}
    for lang in ['en']+CODES:
        chapters=[]
        for chapter,keys in enumerate(CHAPTERS,1):
            pages=[]
            for number,key in enumerate(keys,1):
                f=source/f'{lang}_{key}.webp'
                data=f.read_bytes()
                if data[:4]!=b'RIFF' or data[8:12]!=b'WEBP' or int.from_bytes(data[4:8],'little')+8!=len(data):
                    raise ValueError(f)
                version=hashlib.sha256(data).hexdigest()[:24]
                src=f'media/{lang}/{chapter}/{number}-{version}.webp'
                dst=public/src
                dst.parent.mkdir(exist_ok=True,parents=True)
                if not dst.exists():
                    try:os.link(f,dst)
                    except OSError:shutil.copyfile(f,dst)
                if not dst.samefile(f) and dst.read_bytes()!=data:raise ValueError(dst)
                if lang=='en':
                    originals[key]=(src,version)
                    continue
                en,enver=originals[key]
                pages.append(dict(id=str(number),src=src,en=en,version=version+'-'+enver))
                mapping[f'{lang}:{chapter}:{number}:{version}-{enver}']=f'{lang}/{key}.png'
            chapters.append(dict(id=str(chapter),pages=pages))
        if lang!='en':catalog[lang]=chapters
    for name,obj in [('sources',mapping),('manifest',dict(languages=catalog))]:
        tmp=app/(name+'.tmp')
        tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')),encoding='utf8')
        tmp.replace(app/(name+'.json'))
    print('Indexed',len(mapping),'translations and',len(originals),'originals')
if __name__=='__main__':package(Path(sys.argv[1]),Path(sys.argv[2]))