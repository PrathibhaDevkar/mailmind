# MailMind

MailMind is a Gmail inbox assistant that runs entirely in the browser. It signs you into your Google account, pulls your Gmail messages read-only, and uses Groq (Llama 3.3 70B) to summarize, triage, and let you chat about your inbox.

## Features

- **Google sign-in**: OAuth2 token flow requesting the `gmail.readonly` scope — nothing is ever written back to your inbox.
- **Inbox actions**: Summarize Inbox, Unread Emails, Important/Starred, and Action Needed, each fetched live from the Gmail API and summarized by Gemini.
- **Chat tab**: ask free-form questions about your recent emails.

## Setup

1. Create a Google Cloud OAuth 2.0 **Client ID** (Web application) with the Gmail API's `gmail.readonly` scope enabled, and add `http://localhost:3000` as an authorized JavaScript origin.
2. Get a free [Groq API key](https://console.groq.com/keys).
3. Create a `.env` file in the project root:

   ```
   REACT_APP_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   REACT_APP_GROQ_API_KEY=your-groq-api-key
   ```

4. Install dependencies and run:

   ```bash
   npm install
   npm start
   ```

5. Open [http://localhost:3000](http://localhost:3000) and click "Connect Google Account".

## Security note

Both keys above are compiled directly into the browser bundle (standard for a Create React App `REACT_APP_*` variable) — that's fine for running locally for personal use, but if you ever deploy this publicly, anyone can extract the Groq key and your OAuth client ID from the built JS. For a public deployment, proxy Groq calls through a small backend instead of calling the API directly from the client.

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
