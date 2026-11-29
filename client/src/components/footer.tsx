import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Mail, Monitor } from "lucide-react";
import { SiFacebook, SiInstagram, SiYoutube } from "react-icons/si";
import { useLibraryAccess } from "@/hooks/use-library-access";

const FACEBOOK_URL = "https://www.facebook.com/share/1Degjg2YnK/";
const INSTAGRAM_URL = "https://www.instagram.com/brightboardapp/";
const YOUTUBE_URL = "https://www.youtube.com/@brightboard-app";

export function Footer() {
  const { t } = useTranslation();
  const { canManage } = useLibraryAccess();
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-border/80 bg-card/80" data-testid="footer">
      <div className="container mx-auto px-4 py-12">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-8">
          <div className="md:col-span-1">
            <Link href="/" className="flex items-center gap-2 mb-4">
              <img 
                src="/logo.png" 
                alt=""
                className="w-10 h-10 rounded-xl object-contain bg-background p-1 ring-1 ring-border/70"
              />
              <span className="font-bold text-xl text-primary">
                BrightBoard
              </span>
            </Link>
            <p className="text-sm text-muted-foreground mb-4">
              {t('footer.description')}
            </p>
            <div className="flex items-center gap-3">
              <a
                href={FACEBOOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="link-facebook-footer"
                className="w-9 h-9 rounded-full bg-[#1877F2] flex items-center justify-center text-white hover:bg-[#1666d8] transition-colors shadow-sm"
                aria-label="Follow BrightBoard on Facebook"
              >
                <SiFacebook className="w-4 h-4" />
              </a>
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="link-instagram-footer"
                className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#fd5949] via-[#d6249f] to-[#285AEB] flex items-center justify-center text-white hover:opacity-90 transition-opacity shadow-sm"
                aria-label="Follow BrightBoard on Instagram"
              >
                <SiInstagram className="w-4 h-4" />
              </a>
              <a
                href={YOUTUBE_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="link-youtube-footer"
                className="w-9 h-9 rounded-full bg-[#FF0000] flex items-center justify-center text-white hover:bg-[#CC0000] transition-colors shadow-sm"
                aria-label="Subscribe to BrightBoard on YouTube"
              >
                <SiYoutube className="w-4 h-4" />
              </a>
              <a
                href="mailto:support@brightboardapp.com"
                data-testid="link-email-footer-icon"
                className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center text-primary hover:bg-primary/20 transition-colors"
                aria-label="Email BrightBoard support"
              >
                <Mail className="w-4 h-4" />
              </a>
            </div>
          </div>

          <div>
            <h4 className="font-semibold mb-4">{t('footer.product')}</h4>
            <ul className="space-y-2 text-sm">
              <li className="pb-2">
                <Link href="/brightboardtv" className="inline-flex items-center gap-2 font-semibold text-primary hover:underline" data-testid="link-brightboardtv-footer">
                  <span className="relative inline-flex w-5 h-5 shrink-0" aria-hidden="true"><Monitor className="w-5 h-5" /><span className="absolute inset-x-0 top-0.5 text-center text-[9px] leading-3 font-bold">B</span></span>
                  BrightboardTV
                </Link>
                <p className="text-xs text-muted-foreground mt-1">{t("footer.tvDescription", { defaultValue: "Open-source presentations. Use, customise and build." })}</p>
              </li>
              <li><Link href="/editor" className="font-semibold text-primary hover:underline" data-testid="link-media-studio-footer">BrightBoard Editor</Link><p className="text-xs text-muted-foreground mt-1">Free open-source image, video & audio creation.</p></li>
              <li>
                <Link href="/pricing" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-pricing">
                  {t('common.pricing')}
                </Link>
              </li>
              <li>
                <Link href="/features" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-features">
                  {t('common.features')}
                </Link>
              </li>
              <li>
                <Link href="/how-it-works" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-how-it-works">
                  {t('footer.howItWorks')}
                </Link>
              </li>
              <li>
                <Link href="/studio" className="text-muted-foreground hover:text-primary transition-colors font-medium" data-testid="link-teacher-studio">
                  Teacher Studio
                </Link>
              </li>
              <li>
                <Link href="/shared" className="text-muted-foreground hover:text-primary transition-colors font-medium" data-testid="link-shared-documents">
                  Shared documents
                </Link>
              </li>
              <li>
                <Link href="/flashcards" className="text-muted-foreground hover:text-primary transition-colors font-medium" data-testid="link-flashcards">
                  Free Flashcards
                </Link>
              </li>
              {canManage && <li><Link href="/library/manage" className="text-muted-foreground hover:text-primary transition-colors font-medium" data-testid="link-library-manage-footer">Manage Flashcards</Link></li>}
              <li>
                <Link href="/resources" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-resources">
                  Free Resources
                </Link>
              </li>
              <li>
                <Link href="/teaching-tips" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-teaching-tips">
                  Teaching Tips
                </Link>
              </li>
              <li>
                <Link href="/file-tools" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-file-tools">
                  {t('common.fileTools')}
                </Link>
              </li>
              <li>
                <Link href="/signup" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-get-started">
                  {t('common.getStarted')}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold mb-4">{t('footer.legal')}</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/terms" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-terms">
                  {t('footer.terms')}
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-privacy">
                  {t('footer.privacy')}
                </Link>
              </li>
              <li>
                <Link href="/refund" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-refund">
                  {t('footer.refund')}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold mb-4">{t('footer.earn')}</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/affiliate" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-affiliate">
                  {t('footer.affiliate')}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold mb-4">{t('footer.company')}</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/about" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-about">
                  {t('footer.about')}
                </Link>
              </li>
              <li><Link href="/careers" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-careers-footer">Careers</Link></li>
              <li><Link href="/developers" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-developers-footer">Developers</Link></li>
              <li>
                <Link href="/blog" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog">
                  {t('footer.blog')}
                </Link>
              </li>
              <li>
                <Link href="/contact" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-contact">
                  {t('footer.contactUs')}
                </Link>
              </li>
              <li>
                <a 
                  href="mailto:support@brightboardapp.com" 
                  className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-2"
                  data-testid="link-email"
                >
                  <Mail className="w-4 h-4 shrink-0" />
                  <span className="break-all">support@brightboardapp.com</span>
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold mb-4">From the Blog</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/blog/ai-classroom" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-ai">
                  AI in the Classroom
                </Link>
              </li>
              <li>
                <Link href="/blog/stem-africa" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-stem">
                  STEM Education in Africa
                </Link>
              </li>
              <li>
                <Link href="/blog/differentiated-instruction" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-diff">
                  Differentiated Instruction
                </Link>
              </li>
              <li>
                <Link href="/blog/classroom-culture" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-culture">
                  Positive Classroom Culture
                </Link>
              </li>
              <li>
                <Link href="/blog/project-based-learning" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-pbl">
                  Project-Based Learning
                </Link>
              </li>
              <li>
                <Link href="/blog/storytelling-education" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-story">
                  Storytelling in Education
                </Link>
              </li>
              <li>
                <Link href="/blog/teacher-self-care" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-selfcare">
                  Teacher Self-Care
                </Link>
              </li>
              <li>
                <Link href="/blog/assessment-learning" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-assessment">
                  Assessment for Learning
                </Link>
              </li>
              <li>
                <Link href="/blog/early-childhood" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-early">
                  Early Childhood Education
                </Link>
              </li>
              <li>
                <Link href="/blog/parent-teacher" className="text-muted-foreground hover:text-foreground transition-colors" data-testid="link-blog-parents">
                  Parent-Teacher Communication
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t mt-8 pt-8 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-sm text-muted-foreground">
              &copy; {currentYear} BrightBoard. All rights reserved.
            </p>
            <p className="text-xs text-muted-foreground/70">
              Powered by Afro AI (Keyo Technologies)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href={YOUTUBE_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="link-youtube-bottom"
              className="flex items-center gap-2 text-sm text-[#CC0000] dark:text-red-400 hover:underline transition-colors font-medium"
              aria-label="Subscribe to BrightBoard on YouTube"
            >
              <SiYoutube className="w-4 h-4" />
              Subscribe on YouTube
            </a>
            <a
              href={FACEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="link-facebook-bottom"
              className="flex items-center gap-2 text-sm text-[#1877F2] hover:text-[#1666d8] transition-colors font-medium"
            >
              <SiFacebook className="w-4 h-4" />
              Follow us on Facebook
            </a>
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="link-instagram-bottom"
              className="flex items-center gap-2 text-sm text-[#d6249f] hover:opacity-80 transition-opacity font-medium"
            >
              <SiInstagram className="w-4 h-4" />
              Follow us on Instagram
            </a>
          </div>
          <p className="text-sm text-muted-foreground">
            Made with love for educators worldwide
          </p>
        </div>
      </div>
    </footer>
  );
}
