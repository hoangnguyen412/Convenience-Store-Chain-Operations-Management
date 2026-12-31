# CS Chain web client

Follow the [project setup](../README.md) to prepare the API and database. Run these commands from the repository root.

```powershell
npm.cmd --prefix FE ci
npm.cmd --prefix FE run dev
```

Open [localhost:5173](http://localhost:5173). The default API URL is `http://localhost:3001/api`. To override it, set `VITE_API_URL` in `FE/.env` and restart Vite. Keep database credentials and JWT secrets in the backend only.

## Account access

The header shows pages available to the signed-in role. Express enforces permissions. **Change password** requires the current password and a different new password of at least 12 characters and at most 72 UTF-8 bytes. Sign in again after saving. Finish checkout before changing passwords because the cart is held in memory.

## Checks

Run `npm.cmd --prefix FE run lint` and `npm.cmd --prefix FE run build`. Vite writes the production bundle to `FE/dist/`.
