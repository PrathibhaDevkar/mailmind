# MailMind

MailMind is a Gmail inbox assistant. It signs you into your Google account, pulls your Gmail messages read-only, and uses Groq (`openai/gpt-oss-20b`) to summarize, triage, and let you chat about your inbox.

**Live demo: [https://email-agent-rouge.vercel.app](https://email-agent-rouge.vercel.app)**

## Features

- **Google sign-in**: OAuth2 token flow requesting the `gmail.readonly` scope — nothing is ever written back to your inbox.
- **Inbox actions**: Summarize Inbox, Unread Emails, Important/Starred, and Action Needed, each fetched live from the Gmail API and summarized by Groq.
- **Chat tab**: ask free-form questions about your recent emails.
- **Local caching**: each inbox action's result is cached in your browser for 10 minutes, so re-opening a tab or re-clicking the same action doesn't re-spend API calls. A "Refresh" link forces a live re-fetch.
- **Newsletter detection**: emails carrying a `List-Unsubscribe` header get a badge and a one-click unsubscribe link, pulled straight from Gmail metadata (never sent to the model).

## Architecture

The Groq API is called through a serverless function (`api/groq.js`), not directly from the browser — the Groq key lives only in a server-side environment variable and is never bundled into the client. The proxy also hardcodes the model and caps output tokens, so it can't be abused to run arbitrary/expensive requests even though the endpoint itself is unauthenticated.

Google's OAuth client ID *is* visible in the browser bundle — that's expected and safe, client IDs are meant to be public. Each visitor signs into their own Google account; no Gmail data is shared between users.

## Setup

1. Create a Google Cloud OAuth 2.0 **Client ID** (Web application) with the Gmail API's `gmail.readonly` scope enabled, and add `http://localhost:3000` as an authorized JavaScript origin (add your deployed domain too, once you have one).
2. Get a free [Groq API key](https://console.groq.com/keys).
3. Create a `.env` file in the project root:

   ```
   REACT_APP_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GROQ_API_KEY=your-groq-api-key
   ```

   Note `GROQ_API_KEY` has **no** `REACT_APP_` prefix — that's what keeps it out of the client bundle.

4. Install dependencies:

   ```bash
   npm install
   ```

5. Run it. Because the Groq calls go through a serverless function, plain `npm start` (Create React App's dev server) **cannot** serve `/api/groq` — use the [Vercel CLI](https://vercel.com/docs/cli) instead, which runs the static app and the API function together:

   ```bash
   npm install -g vercel
   vercel dev
   ```

6. Open the printed local URL and click "Connect Google Account".

## Deployment

Deployed on [Vercel](https://vercel.com) (free tier): `vercel link`, then `vercel env add GROQ_API_KEY` / `vercel env add REACT_APP_GOOGLE_CLIENT_ID` for both Production and Preview, then `vercel --prod`. Remember to add the deployed domain to the OAuth client's Authorized JavaScript origins afterward.

Since the `gmail.readonly` scope is sensitive, an unverified OAuth app can only be used by accounts added as test users in the Google Cloud OAuth consent screen — anyone else will be blocked or see an "unverified app" warning until the app goes through Google's verification process.

---

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in your browser.

The page will reload when you make changes.\
You may also see any lint errors in the console.

### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can't go back!**

If you aren't satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you're on your own.

You don't have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn't feel obligated to use this feature. However we understand that this tool wouldn't be useful if you couldn't customize it when you are ready for it.

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

### Code Splitting

This section has moved here: [https://facebook.github.io/create-react-app/docs/code-splitting](https://facebook.github.io/create-react-app/docs/code-splitting)

### Analyzing the Bundle Size

This section has moved here: [https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size](https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size)

### Making a Progressive Web App

This section has moved here: [https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app](https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app)

### Advanced Configuration

This section has moved here: [https://facebook.github.io/create-react-app/docs/advanced-configuration](https://facebook.github.io/create-react-app/docs/advanced-configuration)

### Deployment

This section has moved here: [https://facebook.github.io/create-react-app/docs/deployment](https://facebook.github.io/create-react-app/docs/deployment)

### `npm run build` fails to minify

This section has moved here: [https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify](https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify)
