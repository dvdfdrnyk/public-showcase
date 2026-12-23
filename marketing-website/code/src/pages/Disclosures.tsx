import { useRef, useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import NotFound from "./NotFound";

type TabType = "disclaimers" | "terms" | "privacy";

const TAB_PARAM_MAP: Record<string, TabType> = {
  disclaimers: "disclaimers",
  terms: "terms",
  privacy: "privacy",
};

const TAB_PATH: Record<TabType, string> = {
  disclaimers: "/disclosures/disclaimers",
  terms: "/disclosures/terms",
  privacy: "/disclosures/privacy",
};

const Disclosures = () => {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  const tabsScrollRef = useRef<HTMLDivElement>(null);
  const [tabFade, setTabFade] = useState({ left: false, right: false });

  useEffect(() => {
    const el = tabsScrollRef.current;
    if (!el) return;
    const update = () =>
      setTabFade({
        left: el.scrollLeft > 4,
        right: el.scrollLeft < el.scrollWidth - el.clientWidth - 4,
      });
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  if (tab && !TAB_PARAM_MAP[tab]) return <NotFound />;

  const activeTab: TabType = tab ? TAB_PARAM_MAP[tab] : "disclaimers";

  const handleScrollTo = (link: string) => {
    const element = document.getElementById(`#${link}`);
    if (!element) return;
    const top = element.getBoundingClientRect().top + window.scrollY - 96;
    window.scrollTo({ top, behavior: "smooth" });
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const tabs = [
    { id: "disclaimers" as TabType, label: "Disclaimers" },
    { id: "terms" as TabType, label: "Terms of Service" },
    { id: "privacy" as TabType, label: "Privacy Policy" },
  ];

  const disclaimers = [
    { href: "general-disclaimers", text: "General Disclaimers" },
    { href: "forward-looking", text: "Forward-Looking Statements" },
    { href: "accuracy", text: "Accuracy of Information" },
    { href: "investment-risk", text: "Investment Risk" },
    { href: "external-links", text: "External Links" },
    { href: "limitation", text: "Limitation of Liability" },
    { href: "trademark", text: "Trademark Notice" },
  ];

  const terms = [
    { href: "acceptance", text: "Acceptance of Terms" },
    { href: "accounts", text: "Accounts" },
    { href: "access", text: "Access to the Site" },
    { href: "indemnification", text: "Indemnification" },
    { href: "third-party", text: "Third-Party Links & Ads" },
    {
      href: "financial-regulatory-services",
      text: "Financial & Regulatory Disclosures",
    },
    { href: "disclaimer-of-warranties", text: "Disclaimers" },
    { href: "limitation-liability", text: "Limitation of Liability" },
    { href: "termination", text: "Term & Termination" },
    { href: "changes", text: "Changes to Terms" },
    { href: "governing-law", text: "Dispute Resolution" },
    { href: "export", text: "Export" },
    { href: "electronic-comms", text: "Electronic Communications" },
    { href: "entire-agreement", text: "Entire Agreement" },
    { href: "copyright", text: "Copyright & Trademark" },
    { href: "contact-terms", text: "Contact" },
  ];

  const privacy = [
    { href: "introduction", text: "Introduction" },
    { href: "information-collected", text: "Information We Collect" },
    { href: "information-use", text: "How We Use Your Information" },
    { href: "information-sharing", text: "How We Share Your Information" },
    { href: "glba-privacy", text: "Gramm-Leach-Bliley Act" },
    { href: "ccpa-cpra", text: "California Residents" },
    { href: "cookies", text: "Cookies & Tracking Technologies" },
    { href: "data-security", text: "Data Security" },
    { href: "data-retention", text: "Data Retention" },
    { href: "external-links-privacy", text: "External Links" },
    { href: "childrens-privacy", text: "Children's Privacy" },
    { href: "changes-notice", text: "Changes to This Notice" },
    { href: "contact", text: "Contact" },
  ];

  const generate_section_overview = (
    section_map: {
      href: string;
      text: string;
    }[],
  ) => {
    return (
      <nav className={`space-y-2 text-sm ${sectionOverviewFont}`}>
        {section_map.map((entry, index) => {
          return (
            <button
              id={"#btn-" + entry.href}
              key={"section_overview_entry_" + index}
              className="block text-left whitespace-nowrap text-muted-foreground hover:text-foreground transition-colors"
              onClick={(event: React.BaseSyntheticEvent) => {
                handleScrollTo(event.target.id.replace("#btn-", ""));
              }}
            >
              {entry.text}
            </button>
          );
        })}
      </nav>
    );
  };

  const sectionOverviewFont = "font-display";

  return (
    <div className="pt-20">
      <section className="py-12 md:py-12">
        <div
          className="editorial-container-wide animate-fast-fade-in"
          style={{
            backgroundColor: "#121212",
            paddingBottom: "2px",
          }}
        >
          {/* Page Title */}
          <div className="text-left mb-6 animate-fade-in">
            <h1 className="font-display text-ivory text-[clamp(22px,3vw,34px)] leading-[1.4] mb-6">
              Disclosures
            </h1>
            <p className="font-editorial text-muted-foreground leading-relaxed">
              Sample disclosures for this portfolio copy; not a real offer.
            </p>
          </div>

          <div className="mb-8">
            <div className="section-divider mb-6" />
            {/* Tab Navigation */}
            <div className="relative mb-12">
              {/* Left edge fade — visible once the row has been scrolled right */}
              <div
                className="pointer-events-none absolute left-0 top-0 bottom-0 w-12 z-10 transition-opacity duration-200"
                style={{
                  background: "linear-gradient(to right, #121212, transparent)",
                  opacity: tabFade.left ? 1 : 0,
                }}
              />
              {/* Right edge fade — visible when overflow content remains to the right */}
              <div
                className="pointer-events-none absolute right-0 top-0 bottom-0 w-12 z-10 transition-opacity duration-200"
                style={{
                  background: "linear-gradient(to left, #121212, transparent)",
                  opacity: tabFade.right ? 1 : 0,
                }}
              />
              <div ref={tabsScrollRef} className="flex gap-2 overflow-x-auto">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => navigate(TAB_PATH[tab.id])}
                    className={`min-button-width px-4 py-2 text-sm font-editorial border transition-colors ${
                      activeTab === tab.id
                        ? "border-foreground bg-foreground text-background"
                        : "border-hairline text-muted-foreground hover:text-foreground hover:border-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            {/* Content Area */}
            <div className="grid lg:grid-cols-[200px_1fr] lg:gap-16 gap-4">
              {/* Section Overview Sidebar */}
              <div className="">
                <aside className="hidden lg:block sticky top-24">
                  <button onClick={() => scrollToTop()}>
                    <h3 className="pt-2 font-display text-sm uppercase tracking-wider text-ivory/90 hover:text-white transition-colors mb-4">
                      Section Overview
                    </h3>
                  </button>
                  {activeTab === "disclaimers" &&
                    generate_section_overview(disclaimers)}
                  {activeTab === "terms" && generate_section_overview(terms)}
                  {activeTab === "privacy" &&
                    generate_section_overview(privacy)}
                </aside>
              </div>

              {/* Main Content */}
              <div className="space-y-10">
                {activeTab === "disclaimers" && <DisclaimersContent />}
                {activeTab === "terms" && <TermsContent />}
                {activeTab === "privacy" && <PrivacyContent />}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

const DisclaimersContent = () => (
  <>
    <article id="#general-disclaimers">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        General Disclaimers
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        "23 Street" is the marketing name for 23 Street Sample Co. and its
        subsidiaries, and is used for branding purposes. 23 Street™ is a
        trademark of 23 Street Sample Co. All rights reserved.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street Sample Co. is not currently registered as an
        investment adviser with the U.S. Securities and Exchange Commission or
        any state securities authority. The
        content on this website is provided for informational and educational
        purposes only and does not constitute investment advice, a
        recommendation, or an offer or solicitation to buy or sell any security,
        financial instrument, or investment product. Nothing on this website
        constitutes legal, financial, tax, or other professional advice. Any
        opinions expressed are solely those of the author(s) and are subject to
        change without notice.
      </p>
    </article>

    <article id="#forward-looking">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Forward-Looking Statements
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Certain statements on this website, including projections, expectations,
        and other forward-looking statements, are based on assumptions believed
        to be reasonable at the time of publication. These statements are
        subject to risks, uncertainties, and other factors that could cause
        actual outcomes to differ materially from those expressed or implied. 23
        Street undertakes no obligation to update any forward-looking statement
        to reflect events or circumstances after the date of publication.
      </p>
    </article>

    <article id="#accuracy">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Accuracy of Information
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street does not warrant the accuracy, completeness, or timeliness of
        the content on this website. Information may not reflect individual
        circumstances and may become outdated. Readers are solely responsible
        for conducting independent research and for consulting with qualified
        financial, legal, or tax advisers regarding their specific objectives,
        risk tolerance, and financial situation.
      </p>
    </article>

    <article id="#investment-risk">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Investment Risk
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        All investments involve risk, including the possible loss of principal.
        Past performance is not indicative of future results. Any investment
        strategy discussed on this website may not be appropriate for all
        investors. Readers should carefully evaluate all risks before making any
        investment decision.
      </p>
    </article>

    <article id="#external-links">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        External Links
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        This website may contain links to third-party websites for convenience
        and informational purposes only. 23 Street does not control, endorse, or
        assume responsibility for the content, accuracy, privacy practices, or
        security of any third-party website. Visitors should independently
        review the terms, conditions, and policies of any third-party site
        before use.
      </p>
    </article>

    <article id="#limitation">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Limitation of Liability
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        To the fullest extent permitted by applicable law, 23 Street Sample Co., its
        subsidiaries, affiliates, officers, directors, employees, and agents
        shall not be liable for any direct, indirect, incidental, consequential,
        special, or punitive damages arising from or related to the use of, or
        inability to use, this website or its content, including damages arising
        from errors, omissions, interruptions, or delays in transmission or
        delivery of any content.
      </p>
    </article>

    <article id="#trademark">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Trademark Notice
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street™ is a trademark of 23 Street Sample Co. All other trademarks,
        service marks, and logos appearing on this website are the property of
        their respective owners. Unauthorized use of any mark without the prior
        written consent of the owner is strictly prohibited.
      </p>
    </article>
  </>
);

const TermsContent = () => (
  <>
    <article id="#acceptance">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Acceptance of Terms
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The website located at www.example.com (the "Site") is a copyrighted
        work belonging to 23 Street Sample Co. ("Company", "us", "our", and "we").
        Certain features of the Site may be subject to additional guidelines,
        terms, or rules, which will be posted on the Site in connection with
        such features. All such additional terms, guidelines, and rules are
        incorporated by reference into these Terms.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        THESE TERMS OF USE (THESE "TERMS") SET FORTH THE LEGALLY BINDING TERMS
        AND CONDITIONS THAT GOVERN YOUR USE OF THE SITE. BY ACCESSING OR USING
        THE SITE, YOU ARE ACCEPTING THESE TERMS (ON BEHALF OF YOURSELF OR THE
        ENTITY THAT YOU REPRESENT), AND YOU REPRESENT AND WARRANT THAT YOU HAVE
        THE RIGHT, AUTHORITY, AND CAPACITY TO ENTER INTO THESE TERMS (ON BEHALF
        OF YOURSELF OR THE ENTITY THAT YOU REPRESENT). YOU MAY NOT ACCESS OR USE
        THE SITE OR ACCEPT THE TERMS IF YOU ARE NOT AT LEAST 18 YEARS OLD. IF
        YOU DO NOT AGREE WITH ALL OF THE PROVISIONS OF THESE TERMS, DO NOT
        ACCESS AND/OR USE THE SITE.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        PLEASE BE AWARE THAT SECTION 9.2 CONTAINS PROVISIONS GOVERNING HOW TO
        RESOLVE DISPUTES BETWEEN YOU AND COMPANY. AMONG OTHER THINGS, SECTION
        9.2 INCLUDES AN AGREEMENT TO ARBITRATE WHICH REQUIRES, WITH LIMITED
        EXCEPTIONS, THAT ALL DISPUTES BETWEEN YOU AND US SHALL BE RESOLVED BY
        BINDING AND FINAL ARBITRATION. SECTION 9.2 ALSO CONTAINS A CLASS ACTION
        AND JURY TRIAL WAIVER. PLEASE READ SECTION 9.2 CAREFULLY.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        UNLESS YOU OPT OUT OF THE AGREEMENT TO ARBITRATE WITHIN 30 DAYS: (1) YOU
        WILL ONLY BE PERMITTED TO PURSUE DISPUTES OR CLAIMS AND SEEK RELIEF
        AGAINST US ON AN INDIVIDUAL BASIS, NOT AS A PLAINTIFF OR CLASS MEMBER IN
        ANY CLASS OR REPRESENTATIVE ACTION OR PROCEEDING AND YOU WAIVE YOUR
        RIGHT TO PARTICIPATE IN A CLASS ACTION LAWSUIT OR CLASS-WIDE
        ARBITRATION; AND (2) YOU ARE WAIVING YOUR RIGHT TO PURSUE DISPUTES OR
        CLAIMS AND SEEK RELIEF IN A COURT OF LAW AND TO HAVE A JURY TRIAL.
      </p>
    </article>

    <article id="#accounts">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Accounts
      </h2>
      <h3 className="font-display text-base text-foreground mb-2">
        1.1 Account Creation
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        In order to use certain features of the Site, you must register for an
        account ("Account") and provide certain information about yourself as
        prompted by the account registration form. You represent and warrant
        that: (a) all required registration information you submit is truthful
        and accurate; (b) you will maintain the accuracy of such information.
        You may delete your Account at any time, for any reason, by following
        the instructions on the Site. Company may suspend or terminate your
        Account in accordance with Section 8.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        1.2 Account Responsibilities
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        You are responsible for maintaining the confidentiality of your Account
        login information and are fully responsible for all activities that
        occur under your Account. You agree to immediately notify Company of any
        unauthorized use, or suspected unauthorized use of your Account or any
        other breach of security. Company cannot and will not be liable for any
        loss or damage arising from your failure to comply with the above
        requirements.
      </p>
    </article>

    <article id="#access">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Access to the Site
      </h2>
      <h3 className="font-display text-base text-foreground mb-2">
        2.1 License
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Subject to these Terms, Company grants you a non-transferable,
        non-exclusive, revocable, limited license to use and access the Site
        solely for your own personal, noncommercial use.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        2.2 Certain Restrictions
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The rights granted to you in these Terms are subject to the following
        restrictions: (a) you shall not license, sell, rent, lease, transfer,
        assign, distribute, host, or otherwise commercially exploit the Site,
        whether in whole or in part, or any content displayed on the Site; (b)
        you shall not modify, make derivative works of, disassemble, reverse
        compile or reverse engineer any part of the Site; (c) you shall not
        access the Site in order to build a similar or competitive website,
        product, or service; and (d) except as expressly stated herein, no part
        of the Site may be copied, reproduced, distributed, republished,
        downloaded, displayed, posted or transmitted in any form or by any
        means. Unless otherwise indicated, any future release, update, or other
        addition to functionality of the Site shall be subject to these Terms.
        All copyright and other proprietary notices on the Site (or on any
        content displayed on the Site) must be retained on all copies thereof.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        2.3 Modification
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Company reserves the right, at any time, to modify, suspend, or
        discontinue the Site (in whole or in part) with or without notice to
        you. You agree that Company will not be liable to you or to any third
        party for any modification, suspension, or discontinuation of the Site
        or any part thereof.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        2.4 No Support or Maintenance
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        You acknowledge and agree that Company will have no obligation to
        provide you with any support or maintenance in connection with the Site.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        2.5 Ownership
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        You acknowledge that all the intellectual property rights, including
        copyrights, patents, trade marks, and trade secrets, in the Site and its
        content are owned by Company or Company's suppliers. Neither these Terms
        (nor your access to the Site) transfers to you or any third party any
        rights, title or interest in or to such intellectual property rights,
        except for the limited access rights expressly set forth in Section 2.1.
        Company and its suppliers reserve all rights not granted in these Terms.
        There are no implied licenses granted under these Terms.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        2.6 Feedback
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        If you provide Company with any feedback or suggestions regarding the
        Site ("Feedback"), you hereby assign to Company all rights in such
        Feedback and agree that Company shall have the right to use and fully
        exploit such Feedback and related information in any manner it deems
        appropriate. Company will treat any Feedback you provide to Company as
        non-confidential and non-proprietary. You agree that you will not submit
        to Company any information or ideas that you consider to be confidential
        or proprietary.
      </p>
    </article>

    <article id="#indemnification">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Indemnification
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        You agree to indemnify and hold Company (and its officers, employees,
        and agents) harmless, including costs and attorneys' fees, from any
        claim or demand made by any third party due to or arising out of (a)
        your use of the Site, (b) your violation of these Terms or (c) your
        violation of applicable laws or regulations. Company reserves the right,
        at your expense, to assume the exclusive defense and control of any
        matter for which you are required to indemnify us, and you agree to
        cooperate with our defense of these claims. You agree not to settle any
        matter without the prior written consent of Company. Company will use
        reasonable efforts to notify you of any such claim, action or proceeding
        upon becoming aware of it.
      </p>
    </article>

    <article id="#third-party">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Third-Party Links & Ads; Other Users
      </h2>
      <h3 className="font-display text-base text-foreground mb-2">
        4.1 Third-Party Links & Ads
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The Site may contain links to third-party websites and services, and/or
        display advertisements for third parties (collectively, "Third-Party
        Links & Ads"). Such Third-Party Links & Ads are not under the control of
        Company, and Company is not responsible for any Third-Party Links & Ads.
        Company provides access to these Third-Party Links & Ads only as a
        convenience to you, and does not review, approve, monitor, endorse,
        warrant, or make any representations with respect to Third-Party Links &
        Ads. You use all Third-Party Links & Ads at your own risk, and should
        apply a suitable level of caution and discretion in doing so. When you
        click on any of the Third-Party Links & Ads, the applicable third
        party's terms and policies apply, including the third party's privacy
        and data gathering practices. You should make whatever investigation you
        feel necessary or appropriate before proceeding with any transaction in
        connection with such Third-Party Links & Ads.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        4.2 Other Users
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Your interactions with other Site users are solely between you and such
        users. You agree that Company will not be responsible for any loss or
        damage incurred as the result of any such interactions. If there is a
        dispute between you and any Site user, we are under no obligation to
        become involved.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        4.3 Release
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        You hereby release and forever discharge Company (and our officers,
        employees, agents, successors, and assigns) from, and hereby waive and
        relinquish, each and every past, present and future dispute, claim,
        controversy, demand, right, obligation, liability, action and cause of
        action of every kind and nature (including personal injuries, death, and
        property damage), that has arisen or arises directly or indirectly out
        of, or that relates directly or indirectly to, the Site (including any
        interactions with, or act or omission of, other Site users or any
        Third-Party Links & Ads).
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        IF YOU ARE A CALIFORNIA RESIDENT, YOU HEREBY WAIVE CALIFORNIA CIVIL CODE
        SECTION 1542 IN CONNECTION WITH THE FOREGOING, WHICH STATES: "A GENERAL
        RELEASE DOES NOT EXTEND TO CLAIMS WHICH THE CREDITOR OR RELEASING PARTY
        DOES NOT KNOW OR SUSPECT TO EXIST IN HIS OR HER FAVOR AT THE TIME OF
        EXECUTING THE RELEASE, WHICH IF KNOWN BY HIM OR HER MUST HAVE MATERIALLY
        AFFECTED HIS OR HER SETTLEMENT WITH THE DEBTOR OR RELEASED PARTY."
      </p>
    </article>

    <article id="#financial-regulatory-services">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Financial & Regulatory Disclosures
      </h2>
      <h3 className="font-display text-base text-foreground mb-2">
        5.1 No Investment Advice
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The content on this Site is provided for informational and educational
        purposes only. Nothing on this Site constitutes investment advice, a
        recommendation, or an offer or solicitation to buy or sell any security,
        financial instrument, or investment product. You should not rely on any
        content on this Site as the basis for any investment decision without
        first consulting with a qualified financial adviser regarding your
        specific objectives, risk tolerance, and financial situation.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        5.2 Investment Adviser Registration Status
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street Sample Co. is not currently registered as an
        investment adviser with the U.S. Securities and Exchange Commission or
        any state securities authority. Investment advisory services are
        provided only pursuant to a separate written investment advisory
        agreement. Past performance is not indicative of future results. All
        investments involve risk, including the possible loss of principal.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        5.3 The Standard Card — Credit Product Disclosure
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The Standard Card is a credit product issued by an FDIC-member issuing
        bank pursuant to a card network license. 23 Street Sample Co. is a program
        manager and is not a bank. Banking and credit services are provided by
        the issuing bank. Credit is extended at the sole discretion of the
        issuing bank based on applicable underwriting criteria. Approval is not
        guaranteed. Credit limits, rates, and terms are subject to change. Not
        all applicants will qualify.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The Standard Card is not an investment product. Your investment
        portfolio is used solely to inform credit limit determination and does
        not constitute collateral, a pledge, or a guarantee of repayment.
        Portfolio value may fluctuate, and credit limits are subject to
        adjustment based on portfolio performance and other factors. Investment
        accounts are not FDIC insured, are not bank deposits, and may lose
        value.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Annual Percentage Rate (APR), fees, and other key terms will be
        disclosed in the Schumer Box and cardholder agreement provided at the
        time of application and account opening, as required under the Truth in
        Lending Act and Regulation Z. Please review those disclosures carefully
        before applying or activating your card.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street Sample Co. and the issuing bank are separate and
        distinct entities. Investment adviser fiduciary obligations apply solely to investment
        advisory services and do not extend to credit decisions made by the
        issuing bank.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        5.4 Separation of Services
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Investment advisory services offered by 23 Street Sample Co.
        are separate from and independent of credit products issued by the
        issuing bank. Engaging with one service does not require engagement with
        the other. Company's dual role as investment adviser and card program
        manager may present conflicts of interest.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        5.5 Equal Credit Opportunity
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        We do not discriminate on the basis of race, color, religion, national
        origin, sex, marital status, age, receipt of public assistance income,
        or any other characteristic protected under the Equal Credit Opportunity
        Act or applicable law.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        5.6 California Financial Services Complaints
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        California residents who have complaints regarding investment advisory
        services may contact the California Department of Financial Protection
        and Innovation (DFPI) at dfpi.ca.gov or by telephone at (866) 275-2677.
        Complaints regarding the credit card product may also be directed to the
        DFPI or to the Consumer Financial Protection Bureau (CFPB) at
        consumerfinance.gov.
      </p>
    </article>

    <article id="#disclaimer-of-warranties">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Disclaimers
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        THE SITE IS PROVIDED ON AN "AS-IS" AND "AS AVAILABLE" BASIS, AND COMPANY
        (AND OUR SUPPLIERS) EXPRESSLY DISCLAIM ANY AND ALL WARRANTIES AND
        CONDITIONS OF ANY KIND, WHETHER EXPRESS, IMPLIED, OR STATUTORY,
        INCLUDING ALL WARRANTIES OR CONDITIONS OF MERCHANTABILITY, FITNESS FOR A
        PARTICULAR PURPOSE, TITLE, QUIET ENJOYMENT, ACCURACY, OR
        NON-INFRINGEMENT. WE (AND OUR SUPPLIERS) MAKE NO WARRANTY THAT THE SITE
        WILL MEET YOUR REQUIREMENTS, WILL BE AVAILABLE ON AN UNINTERRUPTED,
        TIMELY, SECURE, OR ERROR-FREE BASIS, OR WILL BE ACCURATE, RELIABLE, FREE
        OF VIRUSES OR OTHER HARMFUL CODE, COMPLETE, LEGAL, OR SAFE. IF
        APPLICABLE LAW REQUIRES ANY WARRANTIES WITH RESPECT TO THE SITE, ALL
        SUCH WARRANTIES ARE LIMITED IN DURATION TO 90 DAYS FROM THE DATE OF
        FIRST USE.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        SOME JURISDICTIONS DO NOT ALLOW THE EXCLUSION OF IMPLIED WARRANTIES, SO
        THE ABOVE EXCLUSION MAY NOT APPLY TO YOU. SOME JURISDICTIONS DO NOT
        ALLOW LIMITATIONS ON HOW LONG AN IMPLIED WARRANTY LASTS, SO THE ABOVE
        LIMITATION MAY NOT APPLY TO YOU.
      </p>
    </article>

    <article id="#limitation-liability">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Limitation of Liability
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        TO THE MAXIMUM EXTENT PERMITTED BY LAW, IN NO EVENT SHALL COMPANY (OR
        OUR SUPPLIERS) BE LIABLE TO YOU OR ANY THIRD PARTY FOR ANY LOST PROFITS,
        LOST DATA, COSTS OF PROCUREMENT OF SUBSTITUTE PRODUCTS, OR ANY INDIRECT,
        CONSEQUENTIAL, EXEMPLARY, INCIDENTAL, SPECIAL OR PUNITIVE DAMAGES
        ARISING FROM OR RELATING TO THESE TERMS OR YOUR USE OF, OR INABILITY TO
        USE, THE SITE, EVEN IF COMPANY HAS BEEN ADVISED OF THE POSSIBILITY OF
        SUCH DAMAGES. ACCESS TO, AND USE OF, THE SITE IS AT YOUR OWN DISCRETION
        AND RISK, AND YOU WILL BE SOLELY RESPONSIBLE FOR ANY DAMAGE TO YOUR
        DEVICE OR COMPUTER SYSTEM, OR LOSS OF DATA RESULTING THEREFROM.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        TO THE MAXIMUM EXTENT PERMITTED BY LAW, NOTWITHSTANDING ANYTHING TO THE
        CONTRARY CONTAINED HEREIN, OUR LIABILITY TO YOU FOR ANY DAMAGES ARISING
        FROM OR RELATED TO THESE TERMS OR YOUR USE OF THE SITE (FOR ANY CAUSE
        WHATSOEVER AND REGARDLESS OF THE FORM OF THE ACTION) WILL AT ALL TIMES
        BE LIMITED TO A MAXIMUM OF FIFTY US DOLLARS ($50.00). THE EXISTENCE OF
        MORE THAN ONE CLAIM WILL NOT ENLARGE THIS LIMIT. YOU AGREE THAT OUR
        SUPPLIERS WILL HAVE NO LIABILITY OF ANY KIND ARISING FROM OR RELATING TO
        THESE TERMS.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        NOTWITHSTANDING THE FOREGOING, THE $50.00 LIABILITY CAP SET FORTH ABOVE
        DOES NOT APPLY TO: (A) CLAIMS ARISING FROM INVESTMENT ADVISORY SERVICES
        PROVIDED BY 23 STREET SAMPLE CO. UNDER A SEPARATE WRITTEN
        INVESTMENT ADVISORY AGREEMENT; (B) CLAIMS ARISING FROM THE STANDARD CARD
        OR ANY CREDIT PRODUCT GOVERNED BY A SEPARATE CARDHOLDER AGREEMENT; (C)
        DAMAGES ARISING FROM COMPANY'S GROSS NEGLIGENCE, FRAUD, OR WILLFUL
        MISCONDUCT; OR (D) LIABILITY THAT CANNOT BE LIMITED UNDER APPLICABLE
        SECURITIES LAWS, CONSUMER FINANCE LAWS, OR OTHER NON-WAIVABLE STATUTORY
        RIGHTS. CLAIMS DESCRIBED IN (A) AND (B) ARE GOVERNED EXCLUSIVELY BY
        THEIR RESPECTIVE PRODUCT AGREEMENTS AND APPLICABLE LAW.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        SOME JURISDICTIONS DO NOT ALLOW THE LIMITATION OR EXCLUSION OF LIABILITY
        FOR INCIDENTAL OR CONSEQUENTIAL DAMAGES, SO THE ABOVE LIMITATION OR
        EXCLUSION MAY NOT APPLY TO YOU.
      </p>
    </article>

    <article id="#termination">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Term & Termination
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Subject to this Section, these Terms will remain in full force and
        effect while you use the Site. We may suspend or terminate your rights
        to use the Site (including your Account) at any time for any reason at
        our sole discretion, including for any use of the Site in violation of
        these Terms. Upon termination of your rights under these Terms, your
        Account and right to access and use the Site will terminate immediately.
        Company will not have any liability whatsoever to you for any
        termination of your rights under these Terms, including for termination
        of your Account. Even after your rights under these Terms are
        terminated, the following provisions of these Terms will remain in
        effect: Sections 2.2 through 2.6 and Sections 3 through 9.
      </p>
    </article>

    <article id="#changes">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Changes to Terms
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        These Terms are subject to occasional revision, and if we make any
        substantial changes, we may notify you by sending you an e-mail to the
        last e-mail address you provided to us (if any), and/or by prominently
        posting notice of the changes on our Site. You are responsible for
        providing us with your most current e-mail address. In the event that
        the last e-mail address that you have provided us is not valid, or for
        any reason is not capable of delivering to you the notice described
        above, our dispatch of the e-mail containing such notice will
        nonetheless constitute effective notice of the changes described in the
        notice. Continued use of our Site following notice of such changes shall
        indicate your acknowledgement of such changes and agreement to be bound
        by the terms and conditions of such changes.
      </p>
    </article>

    <article id="#governing-law">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Dispute Resolution
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Please read the following arbitration agreement in this Section (the
        "Arbitration Agreement") carefully. It requires you to arbitrate
        disputes with Company, its parent companies, subsidiaries, affiliates,
        successors and assigns and all of their respective officers, directors,
        employees, agents, and representatives (collectively, the "Company
        Parties") and limits the manner in which you can seek relief from the
        Company Parties.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (a) Applicability of Arbitration Agreement
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        You agree that any dispute between you and any of the Company Parties
        relating in any way to the Site, the services offered on the Site (the
        "Services") or these Terms will be resolved by binding arbitration,
        rather than in court, except that (1) you and the Company Parties may
        assert individualized claims in small claims court if the claims
        qualify, remain in such court and advance solely on an individual,
        non-class basis; and (2) you or the Company Parties may seek equitable
        relief in court for infringement or other misuse of intellectual
        property rights (such as trademarks, trade dress, domain names, trade
        secrets, copyrights, and patents). This Arbitration Agreement shall
        survive the expiration or termination of these Terms and shall apply,
        without limitation, to all claims that arose or were asserted before you
        agreed to these Terms (in accordance with the preamble) or any prior
        version of these Terms. This Arbitration Agreement does not preclude you
        from bringing issues to the attention of federal, state or local
        agencies. Such agencies can, if the law allows, seek relief against the
        Company Parties on your behalf. For purposes of this Arbitration
        Agreement, "Dispute" will also include disputes that arose or involve
        facts occurring before the existence of this or any prior versions of
        the Agreement as well as claims that may arise after the termination of
        these Terms.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (b) Informal Dispute Resolution
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        There might be instances when a Dispute arises between you and Company.
        If that occurs, Company is committed to working with you to reach a
        reasonable resolution. You and Company agree that good faith informal
        efforts to resolve Disputes can result in a prompt, low-cost and
        mutually beneficial outcome. You and Company therefore agree that before
        either party commences arbitration against the other (or initiates an
        action in small claims court if a party so elects), we will personally
        meet and confer telephonically or via videoconference, in a good faith
        effort to resolve informally any Dispute covered by this Arbitration
        Agreement ("Informal Dispute Resolution Conference"). If you are
        represented by counsel, your counsel may participate in the conference,
        but you will also participate in the conference. The party initiating a
        Dispute must give notice to the other party in writing of its intent to
        initiate an Informal Dispute Resolution Conference ("Notice"), which
        shall occur within 45 days after the other party receives such Notice,
        unless an extension is mutually agreed upon by the parties. Notice to
        Company that you intend to initiate an Informal Dispute Resolution
        Conference should be sent by email to: hello@example.com, or by
        regular mail to 100 Example Avenue, Suite 100, New York, New York 10001.
        The Notice must include: (1) your name, telephone number, mailing
        address, e-mail address associated with your account (if you have one);
        (2) the name, telephone number, mailing address and e-mail address of
        your counsel, if any; and (3) a description of your Dispute. The
        Informal Dispute Resolution Conference shall be individualized such that
        a separate conference must be held each time either party initiates a
        Dispute, even if the same law firm or group of law firms represents
        multiple users in similar cases, unless all parties agree; multiple
        individuals initiating a Dispute cannot participate in the same Informal
        Dispute Resolution Conference unless all parties agree. Engaging in the
        Informal Dispute Resolution Conference is a condition precedent and
        requirement that must be fulfilled before commencing arbitration. The
        statute of limitations and any filing fee deadlines shall be tolled
        while the parties engage in the Informal Dispute Resolution Conference
        process required by this section.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (c) Arbitration Rules and Forum
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        These Terms evidence a transaction involving interstate commerce; and
        notwithstanding any other provision herein with respect to the
        applicable substantive law, the Federal Arbitration Act, 9 U.S.C. § 1 et
        seq., will govern the interpretation and enforcement of this Arbitration
        Agreement and any arbitration proceedings. If the Informal Dispute
        Resolution Process described above does not resolve satisfactorily
        within 60 days after receipt of your Notice, you and Company agree that
        either party shall have the right to finally resolve the Dispute through
        binding arbitration. The arbitration will be conducted by a national
        arbitration provider (the "Arbitration Provider"). Disputes involving
        claims and counterclaims with an amount in controversy under $250,000,
        not inclusive of attorneys' fees and interest, shall be subject to the
        Arbitration Provider's most current streamlined arbitration rules and
        procedures; all other claims shall be subject to the Arbitration
        Provider's most current comprehensive arbitration rules and
        procedures. The Arbitration Provider's rules are available on request.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (d) Authority of Arbitrator
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The arbitrator shall have exclusive authority to resolve all disputes
        subject to arbitration hereunder including, without limitation, any
        dispute related to the interpretation, applicability, enforceability or
        formation of this Arbitration Agreement or any portion of the
        Arbitration Agreement, except for the following: (1) all Disputes
        arising out of or relating to the subsection entitled "Waiver of Class
        or Other Non-Individualized Relief" shall be decided by a court of
        competent jurisdiction and not by an arbitrator; (2) all Disputes about
        the payment of arbitration fees shall be decided only by a court of
        competent jurisdiction; (3) all Disputes about whether either party has
        satisfied any condition precedent to arbitration shall be decided only
        by a court of competent jurisdiction; and (4) all Disputes about which
        version of the Arbitration Agreement applies shall be decided only by a
        court of competent jurisdiction. The arbitrator shall have the authority
        to grant motions dispositive of all or part of any claim or dispute,
        award monetary damages, and grant any non-monetary remedy or relief
        available to an individual party under applicable law. The arbitrator
        shall issue a written award and statement of decision describing the
        essential findings and conclusions on which any award is based. The
        award of the arbitrator is final and binding upon you and us.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (e) Waiver of Jury Trial
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        EXCEPT AS SPECIFIED IN SECTION 9.2(A), YOU AND THE COMPANY PARTIES
        HEREBY WAIVE ANY CONSTITUTIONAL AND STATUTORY RIGHTS TO SUE IN COURT AND
        HAVE A TRIAL IN FRONT OF A JUDGE OR A JURY. YOU AND THE COMPANY PARTIES
        ARE INSTEAD ELECTING THAT ALL COVERED CLAIMS AND DISPUTES SHALL BE
        RESOLVED EXCLUSIVELY BY ARBITRATION UNDER THIS ARBITRATION AGREEMENT,
        EXCEPT AS SPECIFIED IN SECTION 9.2(A) ABOVE.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (f) Waiver of Class or Other Non-Individualized Relief
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        YOU AND COMPANY AGREE THAT EACH OF US MAY BRING CLAIMS AGAINST THE OTHER
        ONLY ON AN INDIVIDUAL BASIS AND NOT ON A CLASS, REPRESENTATIVE, OR
        COLLECTIVE BASIS, AND THE PARTIES HEREBY WAIVE ALL RIGHTS TO HAVE ANY
        DISPUTE BE BROUGHT, HEARD, ADMINISTERED, RESOLVED, OR ARBITRATED ON A
        CLASS, COLLECTIVE, REPRESENTATIVE, OR MASS ACTION BASIS. ONLY INDIVIDUAL
        RELIEF IS AVAILABLE. SUBJECT TO THIS ARBITRATION AGREEMENT, THE
        ARBITRATOR MAY AWARD DECLARATORY OR INJUNCTIVE RELIEF ONLY IN FAVOR OF
        THE INDIVIDUAL PARTY SEEKING RELIEF AND ONLY TO THE EXTENT NECESSARY TO
        PROVIDE RELIEF WARRANTED BY THE PARTY'S INDIVIDUAL CLAIM. THIS
        SUBSECTION DOES NOT PREVENT YOU OR COMPANY FROM PARTICIPATING IN A
        CLASS-WIDE SETTLEMENT OF CLAIMS.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (g) Attorneys' Fees and Costs
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The parties shall bear their own attorneys' fees and costs in
        arbitration unless the arbitrator finds that either the substance of the
        Dispute or the relief sought in the Request was frivolous or was brought
        for an improper purpose (as measured by the standards set forth in
        Federal Rule of Civil Procedure 11(b)).
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (h) Batch Arbitration
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        To increase the efficiency of administration and resolution of
        arbitrations, you and Company agree that in the event that there are 100
        or more individual Requests of a substantially similar nature filed
        against Company by or with the assistance of the same law firm, group of
        law firms, or organizations, within a 30-day period, the Arbitration
        Provider shall (1) administer the arbitration demands in batches of 100
        Requests per batch;
        (2) appoint one arbitrator for each batch; and (3) provide for the
        resolution of each batch as a single consolidated arbitration with one
        set of filing and administrative fees due per side per batch, one
        procedural calendar, one hearing (if any), and one final award ("Batch
        Arbitration"). This Batch Arbitration provision shall in no way be
        interpreted as authorizing a class, collective and/or mass arbitration
        or action of any kind, except as expressly set forth in this provision.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (i) 30-Day Right to Opt Out
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        You have the right to opt out of the provisions of this Arbitration
        Agreement by sending a timely written notice of your decision to opt out
        to: 100 Example Avenue, Suite 100, New York, New York 10001, or by email
        to hello@example.com, within 30 days after first becoming subject to
        this Arbitration Agreement. Your notice must include your name and
        address and a clear statement that you want to opt out of this
        Arbitration Agreement. If you opt out of this Arbitration Agreement, all
        other parts of these Terms will continue to apply to you.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (j) Invalidity, Expiration
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Except as provided in the subsection entitled "Waiver of Class or Other
        Non-Individualized Relief", if any part or parts of this Arbitration
        Agreement are found under the law to be invalid or unenforceable, then
        such specific part or parts shall be of no force and effect and shall be
        severed and the remainder of the Arbitration Agreement shall continue in
        full force and effect. You further agree that any Dispute must be
        initiated via arbitration within the applicable statute of limitation
        for that claim or controversy, or it will be forever time barred.
      </p>
      <h3 className="font-display text-base text-foreground mb-2 mt-6">
        (k) Modification
      </h3>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Notwithstanding any provision in these Terms to the contrary, we agree
        that if Company makes any future material change to this Arbitration
        Agreement, you may reject that change within 30 days of such change
        becoming effective by writing Company at: 100 Example Avenue, Suite 100,
        New York, New York 10001, or by email to hello@example.com.
      </p>
    </article>

    <article id="#export">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Export
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The Site may be subject to U.S. export control laws and may be subject
        to export or import regulations in other countries. You agree not to
        export, reexport, or transfer, directly or indirectly, any U.S.
        technical data acquired from Company, or any products utilizing such
        data, in violation of the United States export laws or regulations.
      </p>
    </article>

    <article id="#electronic-comms">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Electronic Communications
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The communications between you and Company use electronic means, whether
        you use the Site or send us emails, or whether Company posts notices on
        the Site or communicates with you via email. For contractual purposes,
        you (a) consent to receive communications from Company in an electronic
        form; and (b) agree that all terms and conditions, agreements, notices,
        disclosures, and other communications that Company provides to you
        electronically satisfy any legal requirement that such communications
        would satisfy if it were in a hardcopy writing. The foregoing does not
        affect your non-waivable rights.
      </p>
    </article>

    <article id="#entire-agreement">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Entire Agreement
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        These Terms constitute the entire agreement between you and us regarding
        the use of the Site. Our failure to exercise or enforce any right or
        provision of these Terms shall not operate as a waiver of such right or
        provision. The section titles in these Terms are for convenience only
        and have no legal or contractual effect. The word "including" means
        "including without limitation". If any provision of these Terms is, for
        any reason, held to be invalid or unenforceable, the other provisions of
        these Terms will be unimpaired and the invalid or unenforceable
        provision will be deemed modified so that it is valid and enforceable to
        the maximum extent permitted by law. Your relationship to Company is
        that of an independent contractor, and neither party is an agent or
        partner of the other. These Terms, and your rights and obligations
        herein, may not be assigned, subcontracted, delegated, or otherwise
        transferred by you without Company's prior written consent, and any
        attempted assignment, subcontract, delegation, or transfer in violation
        of the foregoing will be null and void. Company may freely assign these
        Terms.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        If you are a California resident, you may report complaints to the
        Complaint Assistance Unit of the Division of Consumer Product of the
        California Department of Consumer Affairs by contacting them in writing
        at 400 R Street, Sacramento, CA 95814, or by telephone at (800)
        952-5210. For complaints related to investment advisory services or
        credit card products, California residents may also contact the
        California Department of Financial Protection and Innovation (DFPI) at
        dfpi.ca.gov or (866) 275-2677.
      </p>
    </article>

    <article id="#copyright">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Copyright & Trademark
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        Copyright 2026 23 Street Sample Co. All rights reserved. 23 Street™ is a
        trademark of 23 Street Sample Co. All other trademarks, logos and service
        marks ("Marks") displayed on the Site are our property or the property
        of other third parties. You are not permitted to use these Marks without
        our prior written consent or the consent of such third party which may
        own the Marks.
      </p>
    </article>

    <article id="#contact-terms">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Contact
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        For questions regarding these Terms, please contact:
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street Sample Co.
        <br />
        100 Example Avenue, Suite 100
        <br />
        New York, NY 10001
        <br />
        United States
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        <a
          href="mailto:hello@example.com"
          className="text-foreground hover:underline"
        >
          hello@example.com
        </a>
      </p>
    </article>
  </>
);

const PrivacyContent = () => (
  <>
    <article id="#introduction">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Introduction
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street Sample Co. and its subsidiaries (collectively, "23 Street,"
        "we," "us," or "our"),
        respect your privacy and are committed to protecting the personal
        information you share with us. This Privacy Notice describes how we
        collect, use, disclose, and safeguard information in connection with
        your use of our website at example.com (the "Website") and any products
        or services we offer.
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        This Notice applies to all users of the Website and, where applicable,
        to clients of 23 Street Sample Co. and applicants or
        cardholders of The Standard Card. Product-specific privacy disclosures,
        including those required under the Gramm-Leach-Bliley Act ("GLBA") for
        investment advisory clients and those required under applicable consumer
        finance laws for card applicants, will be provided separately at the
        time of account opening or application and are incorporated herein by
        reference.
      </p>
    </article>

    <article id="#information-collected">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Information We Collect
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed mb-4">
        We may collect the following categories of information:
      </p>
      <ul className="list-disc list-inside font-editorial text-foreground/85 leading-relaxed space-y-2 ml-4">
        <li>
          <span className="font-medium">Information you provide directly:</span>{" "}
          When you contact us, submit an inquiry, join a waitlist, or apply for
          a product or service, you may provide personal information such as
          your name, email address, phone number, mailing address, and financial
          or investment-related information.
        </li>
        <li>
          <span className="font-medium">
            Information collected automatically:
          </span>{" "}
          When you use the Website, we may automatically collect certain
          technical information, including IP address, browser type, device
          identifiers, pages visited, and referring URLs, through cookies and
          similar tracking technologies. This information is used to operate and
          improve the Website.
        </li>
        <li>
          <span className="font-medium">
            Information related to products and services:
          </span>{" "}
          If you apply for or use The Standard Card or investment advisory
          services offered by 23 Street Sample Co., we may collect
          additional information as described in the applicable product-specific
          privacy disclosures, including financial account information,
          credit-related information, and portfolio data.
        </li>
      </ul>
    </article>

    <article id="#information-use">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        How We Use Your Information
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed mb-4">
        We use the information we collect for the following purposes:
      </p>
      <ul className="list-disc list-inside font-editorial text-foreground/85 leading-relaxed space-y-2 ml-4">
        <li>To respond to inquiries and communicate with you;</li>
        <li>To operate, maintain, and improve the Website;</li>
        <li>
          To process applications and provide products and services you request;
        </li>
        <li>
          To comply with applicable legal and regulatory obligations, including
          those under the Investment Advisers Act of 1940, GLBA, the Equal
          Credit Opportunity Act, and the Fair Credit Reporting Act;
        </li>
        <li>
          To detect, prevent, and respond to fraud, security incidents, and
          other harmful activity;
        </li>
        <li>
          To send communications about our products, services, and updates,
          where you have opted in or where permitted by law.
        </li>
      </ul>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        We do not sell your personal information.
      </p>
    </article>

    <article id="#information-sharing">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        How We Share Your Information
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed mb-4">
        We do not sell or rent your personal information to third parties. We
        may share your information in the following limited circumstances:
      </p>
      <ul className="list-disc list-inside font-editorial text-foreground/85 leading-relaxed space-y-2 ml-4">
        <li>
          <span className="font-medium">Service providers:</span> We may share
          information with vendors and service providers who assist us in
          operating the Website and delivering our products and services,
          subject to confidentiality obligations.
        </li>
        <li>
          <span className="font-medium">Issuing bank and card network:</span> In
          connection with The Standard Card, information may be shared with our
          issuing bank partner and applicable card network as required to
          process applications, issue cards, and administer the card program.
        </li>
        <li>
          <span className="font-medium">Legal and regulatory:</span> We may
          disclose information as required by law, regulation, court order, or
          government authority, or to protect the rights, property, or safety of
          23 Street, its clients, or others.
        </li>
        <li>
          <span className="font-medium">Business transfers:</span> In the event
          of a merger, acquisition, or sale of all or substantially all of our
          assets, personal information may be transferred as part of that
          transaction, subject to applicable legal requirements.
        </li>
      </ul>
    </article>

    <article id="#glba-privacy">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Gramm-Leach-Bliley Act: Financial Privacy
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street Sample Co. is
        subject to the privacy requirements of the Gramm-Leach-Bliley Act. We
        collect nonpublic personal information about our advisory clients only
        as necessary to provide investment advisory services and to comply with
        applicable law. We do not share nonpublic personal information with
        nonaffiliated third parties except as permitted by law and as described
        in the GLBA-compliant privacy notice provided to advisory clients
        separately.
      </p>
    </article>

    <article id="#ccpa-cpra">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        California Residents: CCPA/CPRA
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        If you are a California resident, you may have additional rights under
        the California Consumer Privacy Act, as amended by the California
        Privacy Rights Act ("CCPA/CPRA"), including the right to know what
        personal information we collect and how it is used, the right to request
        deletion of your personal information, and the right to opt out of any
        sale or sharing of your personal information. We do not sell or share
        personal information for cross-context behavioral advertising purposes.
        To exercise your rights, please contact us at hello@example.com. We
        will not discriminate against you for exercising any rights under the
        CCPA/CPRA.
      </p>
    </article>

    <article id="#cookies">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Cookies & Tracking Technologies
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        We use cookies and similar technologies to operate and improve the
        Website. You may control cookie settings through your browser settings;
        however, disabling certain cookies may affect the functionality of the
        Website. We do not currently respond to browser "Do Not Track" signals,
        but we will update this Notice if our practices change.
      </p>
    </article>

    <article id="#data-security">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Data Security
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        We implement reasonable administrative, technical, and physical
        safeguards designed to protect your personal information against
        unauthorized access, disclosure, alteration, or destruction. No system
        is completely secure, and we cannot guarantee the absolute security of
        your information. In the event of a data breach affecting your personal
        information, we will notify you as required by applicable law.
      </p>
    </article>

    <article id="#data-retention">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Data Retention
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        We retain personal information for as long as necessary to fulfill the
        purposes described in this Notice, to provide products and services, and
        to comply with applicable legal, regulatory, and contractual
        obligations. When personal information is no longer needed, we take
        reasonable steps to securely delete or de-identify it.
      </p>
    </article>

    <article id="#external-links-privacy">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        External Links
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The Website may contain links to third-party websites for convenience
        and informational purposes only. 23 Street does not control and is not
        responsible for the privacy practices or content of any third-party
        website. We encourage you to review the privacy policies of any
        third-party site you visit.
      </p>
    </article>

    <article id="#childrens-privacy">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Children's Privacy
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        The Website is not directed to individuals under the age of 18. We do
        not knowingly collect personal information from minors. If you believe
        we have inadvertently collected information from a minor, please contact
        us and we will promptly delete it.
      </p>
    </article>

    <article id="#changes-notice">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Changes to This Notice
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        We reserve the right to amend this Privacy Notice at any time. For
        material changes, we will provide at least 30 days' notice by posting
        the updated Notice on the Website with a revised "Last Updated" date
        and, where practicable, by notifying registered users via email. Your
        continued use of the Website following the effective date of any changes
        constitutes acceptance of the revised Notice.
      </p>
    </article>

    <article id="#contact">
      <h2 className="font-display text-xl md:text-2xl text-foreground mb-4">
        Contact
      </h2>
      <p className="font-editorial text-foreground/85 leading-relaxed">
        For questions, requests, or concerns regarding this Privacy Notice or
        our privacy practices, please contact:
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        23 Street Sample Co.
        <br />
        100 Example Avenue, Suite 100
        <br />
        New York, NY 10001
        <br />
        United States
      </p>
      <br />
      <p className="font-editorial text-foreground/85 leading-relaxed">
        <a
          href="mailto:hello@example.com"
          className="text-foreground hover:underline"
        >
          hello@example.com
        </a>
      </p>
    </article>
  </>
);

export default Disclosures;
