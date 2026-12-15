"""Specialize static YOLO11s grids for smaller square inputs, preserving weights."""
import hashlib, pathlib, urllib.request
source = pathlib.Path("bib.onnx")
if not source.exists():
    url = "https://api.github.com/repos/chbornman/RunnerBibTagger/git/blobs/a6ac856f006448fcd36e2c4beb7b9e4282a99cd9"
    req = urllib.request.Request(url, headers={"Accept":"application/vnd.github.raw+json"})
    with urllib.request.urlopen(req, timeout=120) as response:
        source.write_bytes(response.read())
if hashlib.sha256(source.read_bytes()).hexdigest() != "6d72f0438b292ceeeab768e9c618de6277c03b82f5fb909ad7f066b1556bf9e6":
    raise ValueError("Incorrect bib.onnx checksum")

import numpy as np
import onnx
from onnx import numpy_helper as nh
for side in (320,448):
    m=onnx.load('bib.onnx')
    g=m.graph
    del g.value_info[:]
    for d in g.input[0].type.tensor_type.shape.dim[2:]:
        d.dim_value=side
    n=side//32
    total=21*n*n
    g.output[0].type.tensor_type.shape.dim[-1].dim_value=total
    for a in g.initializer:
        x=nh.to_array(a).copy()
        if 8400 in x.shape:
            parts=np.split(x,[6400,8000],axis=-1)
            x=np.concatenate([p.reshape(*p.shape[:-1],k,k)[...,:k*side//640,:k*side//640].reshape(*p.shape[:-1],-1)
                              for p,k in zip(parts,(80,40,20))],axis=-1)
        elif 'attn/Constant' in a.name and x.dtype==np.int64:
            x[x==400]=n*n
            x[x==20]=n
        elif 'dfl/Constant' in a.name and x.dtype==np.int64:
            x[x==8400]=total
        else: continue
        a.CopyFrom(nh.from_array(x,a.name))
    onnx.checker.check_model(m)
    onnx.save(m,f'bib{side}.onnx')
