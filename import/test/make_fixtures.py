"""Small deterministic NetCDF fixtures, written with Python's standard library.
No external data. CDF-1 fixed dimensions and CDF-2 interleaved record variables.
"""
from pathlib import Path
import struct
root=Path(__file__).resolve().parent/'fixtures'
root.mkdir(exist_ok=True)
u32=lambda n:struct.pack('>I',n)
def pad(data):return data+b'\0'*((-len(data))%4)
def name(s):
    b=s.encode('ascii');return u32(len(b))+pad(b)
def attrs(entries):
    if not entries:return u32(0)*2
    out=u32(12)+u32(len(entries))
    for key,value in entries.items():
        b=value.encode('ascii');out+=name(key)+u32(2)+u32(len(b))+pad(b)
    return out
def build(record=False,version=1):
    n=30
    dims=[('time',0 if record else n),('site',2)]
    datasets=[('time',[0],{'units':'hours since 2024-01-01 00:00:00','calendar':'standard'},6,8),
              ('value',[0,1],{'units':'synthetic units','long_name':'Known two-site signal'},5,8)]
    def header(offsets):
        h=b'CDF'+bytes([version])+u32(n if record else 0)+u32(10)+u32(len(dims))
        for key,size in dims:h+=name(key)+u32(size)
        h+=attrs({'title':'Synthetic reader test, not an observed dataset','license':'CC0-1.0'})+u32(11)+u32(2)
        for (key,indices,at,typ,width),offset in zip(datasets,offsets):
            h+=name(key)+u32(len(indices))+b''.join(map(u32,indices))+attrs(at)+u32(typ)+u32(width if record else width*n)
            h+=struct.pack('>Q' if version==2 else '>I',offset)
        return h
    size=len(header([0,0]))
    offsets=[size,size+(8 if record else 8*n)]
    h=header(offsets)
    if record:
        data=b''.join(struct.pack('>dff',i,100+i,1000+i) for i in range(n))
    else:
        data=b''.join(struct.pack('>d',i) for i in range(n))+b''.join(struct.pack('>ff',100+i,1000+i) for i in range(n))
    path=root/('classic-record-64.nc' if record else 'classic-fixed.nc')
    path.write_bytes(h+data)
    return str(path),len(h+data)
print(build())
print(build(True,2))
(root/'undated.csv').write_text('value\n10\n\n12\nNaN\n14\n15\n',encoding='utf-8')
(root/'decimal-no-header.csv').write_text('2024-01-01;1,5\n2024-01-02;2,5\n2024-01-03;3,5\n2024-01-04;4,5\n',encoding='utf-8')
(root/'invalid-dates.csv').write_text('date,value\n2024-01-01,2\n2024-02-30,4\n',encoding='utf-8')
