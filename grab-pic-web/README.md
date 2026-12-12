# grab-pic-web

The GrabPic frontend: Next.js 16 App Router, React 19, Tailwind 4.

Start the frontend against the [isolated local stack](../deploy/local/README.md) from the repository root:

```sh
npm ci --prefix grab-pic-web
python3 deploy/local/run.py web
```

Open http://127.0.0.1:13003. The browser uses same-origin API routes. Production image and proxy configuration is described in the [Devtron deployment guide](../deploy/devtron/README.md).
