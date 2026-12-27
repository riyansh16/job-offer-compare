/**
 * Assesses made-up, PDF-style resume text against a live job link.
 * Usage: tsx --env-file=.env.local scripts/probeReferralAssessment.ts <job-url> <company>
 */
import { assessReferralJob } from '../src/lib/referrals/assessment';
import { fetchJobPosting } from '../src/lib/referrals/job-posting';

const resumes: Record<string, string> = {
  dense: `TEST CANDIDATE | test@example.com | Bengaluru
SUMMARY
Backend engineer with 5+ years of experience building distributed systems, data platforms and developer tooling.
EXPERIENCE
Example Labs, Senior Software Engineer Jan 2024 – Present
• Led design of a multi-region ledger service in Java, processing 40M transactions/day at 99.99% availability.
• Built a Kafka-based ingestion pipeline handling 2TB/day; cut processing lag from 15 min to 20 sec.
• Introduced canary deployments and automated rollback, reducing failed releases by 60%.
• Mentored 4 engineers and ran weekly design reviews.
Sample Systems, Software Engineer Jul 2021 – Dec 2023
• Developed gRPC and REST services in Go and Python used by 120+ internal teams.
• Migrated 30 services to Kubernetes, lowering infrastructure cost by 35%.
• Implemented distributed tracing and alerting; reduced mean time to recovery by 45%.
• Designed a feature-flag platform serving 500K requests/sec.
Demo Corp, Software Engineer Intern Jan 2021 – Jun 2021
• Built a C++ log parser that improved throughput 3x.
PROJECTS
• Open-source rate limiter in JavaScript with 1.2K GitHub stars.
• Real-time chat app using WebSockets, Redis and React.
EDUCATION
B.E. Computer Science, Example Institute of Technology 2017 – 2021 CGPA 9.1
SKILLS
Java, Go, Python, C++, JavaScript, SQL, Kafka, Redis, Kubernetes, Docker, AWS, Azure, Terraform, gRPC`,
  experienced: `TEST CANDIDATE
test@example.com | +91 00000 00000 | LinkedIn | GitHub
EXPERIENCE
Example Labs Bengaluru, India
Software Engineer II Jul 2022 – Present
• Designed and built an event\u2010driven order plat-
form in Java and Spring Boot, handling 12M+ requests/day with 99.95% availability.
• Re\u00adduced p99 latency by 38% by re\uFB01ning Redis caching and async work\uFB02ows.
• Own on\u2011call, deployments and incident reviews for 6 microservices running on Kubernetes.
Sample Systems Hyderabad, India
Software Engineer Jun 2020 – Jun 2022
• Developed REST APIs in Python and C#; migrated a monolith to Azure, cutting costs by 25%.
EDUCATION
National Institute of Example B.Tech, Computer Science and Engineering 2016 – 2020 CGPA: 8.7/10
SKILLS
Languages: Java, Python, C#, JavaScript | Tools: Docker, Kubernetes, Kafka, Redis, Azure`,
  junior: `TEST CANDIDATE
EXPERIENCE
Example Labs – Software Engineer Aug 2025 – Present
• Built internal dashboards with React and Node.js used by 40+ analysts.
• Wrote unit tests in JavaScript, raising coverage from 55% to 80%.
EDUCATION
National Institute of Example – B.Tech, Computer Science 2021 – 2025
SKILLS
JavaScript, Python, SQL, React`,
};

async function main() {
  const [url, company] = process.argv.slice(2);
  if (!url || !company) throw new Error('Usage: probeReferralAssessment.ts <job-url> <company>');
  const job = await fetchJobPosting(url);
  if (!job.ok) throw new Error('Job page could not be read.');
  for (const [name, resume] of Object.entries(resumes)) {
    for (let run = 1; run <= 3; run++) {
      const { status, matches, gaps } = await assessReferralJob(company, job.text, resume);
      console.log(`${name} #${run}: ${status} matches=${matches.length} gaps=${gaps.length}`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Probe failed.');
  process.exit(1);
});
