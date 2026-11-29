import { notFound } from 'next/navigation';
import WebsiteDevelopmentPage from '../../components/website-development/WebsiteDevelopmentPage';
import { pageSections } from '@/lib/pageContents';

// Privacy policy: every word is the Mint panel's (Contents → page "/privacy-policy"),
// SEO is Website → SEO.
export const revalidate = 60;

export default async function PrivacyPolicy() {
	const sections = await pageSections('/privacy-policy');
	if (!sections.length) notFound();
	return <WebsiteDevelopmentPage sections={sections} />;
}
