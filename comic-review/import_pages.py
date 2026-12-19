"""Import numbered images from LANG/CHAPTER/PAGE.ext without changing the originals."""
import sys,hashlib,re,json,shutil
from pathlib import Path
root=Path(__file__).resolve().parent
def prepare(source):
    result={}
    for code in 'en de es fr id it ja ko nb pt uk'.split():
        folder=source/code
        if not folder.exists():continue
        chapters=[]
        for directory in sorted([p for p in folder.iterdir() if p.is_dir() and p.name.isdigit()],key=lambda p:int(p.name)):
            chapter=str(int(directory.name))
            files=[p for p in directory.iterdir() if p.is_file() and not p.name.startswith('.')]
            if not files or any(not re.fullmatch(r'[0-9]+\.(webp|jpg|jpeg|png|avif)',p.name,re.I) for p in files):raise ValueError(directory)
            pages=[]
            for path in sorted(files,key=lambda p:int(p.stem)):
                page=str(int(path.stem))
                if int(page)!=len(pages)+1:raise ValueError('Missing or duplicate page: '+str(path))
                version=hashlib.sha256(path.read_bytes()).hexdigest()[:24]
                dest=Path('media')/code/chapter/(page+'-'+version+path.suffix.lower().replace('.jpeg','.jpg'))
                dst=root/'public'/dest
                dst.parent.mkdir(exist_ok=True,parents=True)
                if not dst.exists():shutil.copyfile(path,dst)
                if hashlib.sha256(dst.read_bytes()).hexdigest()[:24]!=version:raise ValueError(dst)
                pages.append(dict(id=page,version=version,src=dest.as_posix()))
            if int(chapter)!=len(chapters)+1:raise ValueError('Missing or duplicate chapter: '+str(directory))
            chapters.append(dict(id=chapter,pages=pages))
        if chapters:result[code]=chapters
    english=result.pop('en',[])
    if not english or not result:raise ValueError('Include en/ originals and at least one translation')
    for code,chapters in result.items():
        for i,ch in enumerate(chapters):
            if i>=len(english) or len(ch['pages'])!=len(english[i]['pages']):raise ValueError('English page count differs: '+code+'/'+ch['id'])
            for page,en in zip(ch['pages'],english[i]['pages']):
                page['en']=en['src']
                page['version']+='-'+en['version']
    return result
if __name__=='__main__':
    catalog=prepare(Path(sys.argv[1]))
    file=root/'manifest.json'
    if file.exists():shutil.copyfile(file,root/'manifest.previous.json')
    tmp=root/'manifest.tmp'
    tmp.write_text(json.dumps(dict(languages=catalog),ensure_ascii=False,indent=2),encoding='utf8')
    tmp.replace(file)
    for code,chapters in catalog.items():print(code,[len(c['pages']) for c in chapters])
