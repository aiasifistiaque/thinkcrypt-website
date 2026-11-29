'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import { ChatPanel } from '../../components/site/ChatWidget';

// The same chat as the floating panel, full screen. Back returns to the page the visitor came from.
export default function ChatPage() {
	const router = useRouter();
	const back = useCallback(() => {
		if (window.history.length > 1) router.back();
		else router.push('/');
	}, [router]);

	// Keep the page behind still while chatting (the panel scrolls on its own)
	useEffect(() => {
		const { overflow } = document.body.style;
		document.body.style.overflow = 'hidden';
		window.__lenis?.stop?.();
		return () => {
			document.body.style.overflow = overflow;
			window.__lenis?.start?.();
		};
	}, []);

	return (
		<ChatPanel
			page
			onClose={back}
		/>
	);
}
