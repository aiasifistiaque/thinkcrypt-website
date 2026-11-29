import ChatPage from './ChatPage';

// Full-screen chat for phones: the chat button sends phones here instead of opening the small panel.
export const metadata = {
	title: 'Chat with Thinkcrypt',
	description: 'Ask the Thinkcrypt assistant about our services, Mint or Commerce OS.',
	robots: { index: false, follow: false },
};

export default function Page() {
	return <ChatPage />;
}
