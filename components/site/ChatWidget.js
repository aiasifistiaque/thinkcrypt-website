'use client';

import { Box, Center, Flex, Text } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePathname, useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { PiArrowLeftThin, PiChatCircleDotsThin, PiPaperPlaneRightThin, PiXThin } from 'react-icons/pi';
import { fonts, padding } from '../../lib/constants';

// The chat on every page: a round button drawn like the WhatsApp one (thin ring, "difference" blend), sitting
// just above it, that opens a small chat with the Thinkcrypt assistant (/api/chat → lib/chatbot). The visitor's
// id and the last messages stay in this browser (localStorage), so the chat carries on across pages.
// The reply streams in as Claude writes it and is revealed a few letters per frame, so it reads smoothly.
// On phones the button opens the full-screen /chat page (app/chat) instead of the small panel; both are ChatPanel.
// The message list has data-lenis-prevent: without it the page's Lenis smooth scroll swallows the wheel.
const STORE = 'tc-chat';
const HELLO = 'Hi! I’m the Thinkcrypt assistant. Ask me about our services, Mint or Commerce OS.';

const newId = () =>
	(typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '');

// Plain text with clickable links
const URL_RE = /(https?:\/\/[^\s)]+)/g;
const Linked = ({ text }) =>
	String(text)
		.split(URL_RE)
		.map((part, i) =>
			i % 2 ? (
				<Box
					as='a'
					key={i}
					href={part}
					target='_blank'
					rel='noopener noreferrer'
					textDecoration='underline'
					wordBreak='break-all'>
					{part}
				</Box>
			) : (
				<Fragment key={i}>{part}</Fragment>
			),
		);

const EASE = [0.22, 1, 0.36, 1];
const MotionBox = motion.create ? motion.create(Box) : motion(Box);

// Three dots that rise in turn while the assistant is thinking
const Dots = () => (
	<Flex
		gap='5px'
		align='center'
		h='1.45em'>
		{[0, 1, 2].map(i => (
			<motion.span
				key={i}
				style={{ width: 6, height: 6, borderRadius: 999, background: '#888', display: 'block' }}
				animate={{ y: [0, -4, 0], opacity: [0.4, 1, 0.4] }}
				transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: 'easeInOut' }}
			/>
		))}
	</Flex>
);

const fallbackText = 'Something went wrong — try again, or reach us on WhatsApp.';

// The chat itself. page: full screen (the /chat page on phones); otherwise the small floating panel.
export const ChatPanel = ({ page = false, onClose }) => {
	const [state, setState] = useState({ visitorId: '', messages: [] });
	const [draft, setDraft] = useState('');
	const [busy, setBusy] = useState(false);
	const [waiting, setWaiting] = useState(false); // sent, no words back yet
	const list = useRef(null);
	const input = useRef(null);
	const stick = useRef(true); // keep the list at the bottom unless the visitor scrolled up
	const queue = useRef(''); // streamed letters not shown yet
	const done = useRef(true);
	const frame = useRef(0);

	useEffect(() => {
		let saved = null;
		try {
			saved = JSON.parse(localStorage.getItem(STORE) || 'null');
		} catch {}
		setState(saved?.visitorId ? saved : { visitorId: newId(), messages: [] });
		return () => cancelAnimationFrame(frame.current);
	}, []);

	useEffect(() => {
		if (!state.visitorId || busy) return;
		try {
			localStorage.setItem(STORE, JSON.stringify({ visitorId: state.visitorId, messages: state.messages.slice(-40) }));
		} catch {}
	}, [state, busy]);

	// Focus the box when the chat opens (not on phones, where it would pop the keyboard up), Esc closes it
	useEffect(() => {
		stick.current = true;
		requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight }));
		if (window.matchMedia?.('(pointer: fine)').matches) setTimeout(() => input.current?.focus(), 150);
		const onKey = e => e.key === 'Escape' && onClose?.();
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [onClose]);

	// Follow new words down while the visitor is at the bottom
	useEffect(() => {
		const el = list.current;
		if (el && stick.current) el.scrollTop = el.scrollHeight;
	}, [state.messages, waiting]);

	const onScroll = () => {
		const el = list.current;
		if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
	};

	// Reveal queued letters a few per frame (faster when a lot is waiting) into the last message
	const pump = useCallback(() => {
		const q = queue.current;
		if (q) {
			const n = Math.max(2, Math.ceil(q.length / 12));
			queue.current = q.slice(n);
			setState(s => {
				const msgs = s.messages.slice();
				const last = msgs[msgs.length - 1];
				msgs[msgs.length - 1] = { ...last, text: last.text + q.slice(0, n) };
				return { ...s, messages: msgs };
			});
		}
		if (queue.current || !done.current) frame.current = requestAnimationFrame(pump);
		else setBusy(false);
	}, []);

	const send = async e => {
		e?.preventDefault();
		const text = draft.trim();
		if (!text || busy) return;
		setDraft('');
		setBusy(true);
		setWaiting(true);
		stick.current = true;
		queue.current = '';
		done.current = false;
		setState(s => ({ ...s, messages: [...s.messages, { role: 'user', text }] }));

		let started = false;
		const add = chunk => {
			if (!chunk) return;
			if (!started) {
				started = true;
				setWaiting(false);
				setState(s => ({ ...s, messages: [...s.messages, { role: 'assistant', text: '' }] }));
				frame.current = requestAnimationFrame(pump);
			}
			queue.current += chunk;
		};
		try {
			const res = await fetch('/api/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ visitorId: state.visitorId, message: text, page: window.location.pathname }),
			});
			if ((res.headers.get('content-type') || '').includes('json')) add((await res.json())?.reply || fallbackText);
			else if (res.body) {
				const reader = res.body.getReader();
				const decoder = new TextDecoder();
				for (;;) {
					const { value, done: end } = await reader.read();
					if (end) break;
					add(decoder.decode(value, { stream: true }));
				}
			} else add(await res.text());
		} catch {}
		if (!started) add(fallbackText);
		done.current = true;
	};

	const messages = [{ role: 'assistant', text: HELLO }, ...state.messages];

	return (
		<>
			<MotionBox
				initial={page ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.96 }}
				animate={page ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
				exit={{ opacity: 0, y: 16, scale: 0.97 }}
				transition={{ duration: page ? 0.2 : 0.32, ease: EASE }}
				style={{ transformOrigin: 'bottom right' }}
				display='flex'
				role={page ? 'main' : 'dialog'}
				aria-label='Chat with Thinkcrypt'
				flexDirection='column'
				position='fixed'
				zIndex={page ? 1000 : 999}
				{...(page
					? { inset: 0, h: '100dvh', w: '100%' }
					: {
							right: { base: '12px', md: padding.lgBody },
							left: { base: '12px', md: 'auto' },
							bottom: { base: '12px', md: '2rem' },
							w: { base: 'auto', md: '370px' },
							h: { base: 'min(560px, calc(100dvh - 24px))', md: 'min(560px, calc(100vh - 4rem))' },
							border: '1px solid #111',
							boxShadow: '0 12px 40px rgba(0,0,0,.18)',
						})}
				bg='#fefefe'
				color='#111'
				fontFamily={fonts.primary}
				overscrollBehavior='contain'>
					<Flex
						align='center'
						justify='space-between'
						gap={2}
						px={page ? 2 : 4}
						py={3}
						pt={page ? 'max(12px, env(safe-area-inset-top))' : 3}
						bg='#111'
						color='#fefefe'>
						{page && (
							<Center
								as='button'
								type='button'
								onClick={onClose}
								aria-label='Back'
								boxSize='2.5rem'
								bg='transparent'
								cursor='pointer'>
								<PiArrowLeftThin
									size='1.3rem'
									color='#fefefe'
								/>
							</Center>
						)}
						<Box flex={1}>
							<Text
								color='#fefefe'
								fontSize='12px'
								letterSpacing='0.08em'
								textTransform='uppercase'>
								Thinkcrypt assistant
							</Text>
							<Text
								color='#bdbdbd'
								fontSize='11px'>
								Answers right away · our team follows up
							</Text>
						</Box>
						{!page && (
						<Center
							as='button'
							type='button'
							onClick={onClose}
							aria-label='Close the chat'
							boxSize='2rem'
							bg='transparent'
							cursor='pointer'>
							<PiXThin
								size='1.2rem'
								color='#fefefe'
							/>
						</Center>
						)}
					</Flex>

					<Flex
						ref={list}
						onScroll={onScroll}
						data-lenis-prevent=''
						direction='column'
						gap={2}
						flex={1}
						minH={0}
						overflowY='auto'
						overscrollBehavior='contain'
						px={3}
						py={4}>
						{messages.map((m, i) => (
							<MotionBox
								key={i}
								initial={i ? { opacity: 0, y: 8 } : false}
								animate={{ opacity: 1, y: 0 }}
								transition={{ duration: 0.25, ease: EASE }}
								alignSelf={m.role === 'user' ? 'flex-end' : 'flex-start'}
								maxW='85%'
								px={3}
								py={2}
								bg={m.role === 'user' ? '#111' : '#f0f0f0'}
								color={m.role === 'user' ? '#fefefe' : '#111'}
								fontSize='14px'
								lineHeight='1.45'
								whiteSpace='pre-wrap'
								wordBreak='break-word'>
								<Linked text={m.text} />
							</MotionBox>
						))}
						<AnimatePresence>
							{waiting && (
								<MotionBox
									key='dots'
									initial={{ opacity: 0, y: 8 }}
									animate={{ opacity: 1, y: 0 }}
									exit={{ opacity: 0 }}
									transition={{ duration: 0.2 }}
									alignSelf='flex-start'
									px={3}
									py={2}
									bg='#f0f0f0'
									aria-label='The assistant is typing'>
									<Dots />
								</MotionBox>
							)}
						</AnimatePresence>
					</Flex>

					<Flex
						as='form'
						onSubmit={send}
						borderTop='1px solid #111'
						pb={page ? 'env(safe-area-inset-bottom)' : 0}
						align='center'>
						<Box
							as='input'
							ref={input}
							value={draft}
							onChange={e => setDraft(e.target.value)}
							maxLength={1000}
						enterKeyHint='send'
							placeholder='Write a message…'
							aria-label='Your message'
							flex={1}
							px={4}
							py={3}
							bg='transparent'
							color='#111'
							fontSize={page ? '16px' : '14px'}
							outline='none'
							border='none'
						/>
						<Center
							as='button'
							type='submit'
							aria-label='Send'
							boxSize='2.75rem'
							bg='transparent'
							cursor={busy || !draft.trim() ? 'default' : 'pointer'}
							opacity={busy || !draft.trim() ? 0.35 : 1}
							transition='opacity .2s'>
							<PiPaperPlaneRightThin
								size='1.3rem'
								color='#111'
							/>
						</Center>
					</Flex>
			</MotionBox>
		</>
	);
};

// The round button (above WhatsApp) and the floating panel. Phones go to /chat; nothing shows on /chat itself.
const ChatWidget = () => {
	const [open, setOpen] = useState(false);
	const pathname = usePathname();
	const router = useRouter();
	const close = useCallback(() => setOpen(false), []);
	useEffect(() => setOpen(false), [pathname]);
	if (pathname === '/chat') return null;

	const start = () => {
		if (window.matchMedia('(max-width: 47.99em)').matches) router.push('/chat');
		else setOpen(true);
	};

	return (
		<>
			<AnimatePresence>
				{!open && (
					<MotionBox
						key='launcher'
						initial={{ opacity: 0, scale: 0.6 }}
						animate={{ opacity: 1, scale: 1 }}
						exit={{ opacity: 0, scale: 0.6 }}
						transition={{ duration: 0.25, ease: EASE }}
						position='fixed'
						zIndex={998}
						right={{ base: padding.baseBody, md: padding.lgBody }}
						bottom={{ base: '4.25rem', md: '5.25rem' }}
						mixBlendMode='difference'>
						<Center
							as='button'
							type='button'
							onClick={start}
							onMouseEnter={() => router.prefetch('/chat')}
							aria-label='Chat with the Thinkcrypt assistant'
							title='Chat with us'
							boxSize={{ base: '2.25rem', md: '2.5rem' }}
							borderRadius='full'
							border='.5px solid #fefefe'
							bg='transparent'
							color='#fefefe'
							cursor='pointer'
							transition='transform .25s'
							_hover={{ transform: 'scale(1.06)' }}>
							<PiChatCircleDotsThin
								size='1.25rem'
								color='#fefefe'
							/>
						</Center>
					</MotionBox>
				)}
			</AnimatePresence>
			<AnimatePresence>{open && <ChatPanel key='panel' onClose={close} />}</AnimatePresence>
		</>
	);
};

export default ChatWidget;
