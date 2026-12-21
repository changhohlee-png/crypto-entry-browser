from pathlib import Path
s=Path('shell.html').read_text()
for tag,file in [('STYLE','guard.css'),('GUARD','guard.html'),('ENGINE','engine.js'),('APP','app.js'),('LOGIC','guard.js')]:
 s=s.replace('/*'+tag+'*/',Path(file).read_text())
Path('index.html').write_text(s)
