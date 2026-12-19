"""Build an offline sample and a clean source archive, excluding all real pages and feedback."""
from pathlib import Path
import base64,zipfile
root=Path(__file__).resolve().parent
public=root/'public'
def read(name):return (public/name).read_text('utf8')
html=read('index.html').split('<link')[0]+'<style>'+read('style.css')+'</style></head><body>'+read('index.html').split('<body>')[1].split('</body>')[0]
sky=base64.b64encode((public/'sky.svg').read_bytes()).decode()
html+='<script>window.embeddedSky="data:image/svg+xml;base64,'+sky+'";</script><script>'+read('i18n.js')+'</script><script>'+read('guide.js')+'</script><script>'+read('app.js')+'</script></body></html>'
(root/'preview.html').write_text(html,encoding='utf8')
with zipfile.ZipFile(root/'comic-review.zip','w',zipfile.ZIP_DEFLATED) as z:
    for f in [*(root.glob('*.py')),root/'read-worker.mjs',root/'preview.html',root/'README.md',root/'requirements.txt',root/'.gitignore',*(public.glob('*.*'))]:
        if f.is_file():z.write(f,'comic-review/'+str(f.relative_to(root)).replace(chr(92),'/'))
