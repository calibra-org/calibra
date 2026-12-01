# Recommendations: sources

The full bibliography behind [recommendations.md](recommendations.md), gathered on 2026-12-01.

- **[2nd]** marks a secondary source: a summary or search snippet, used where the primary page was blocked or had changed.
- **(verified)** marks a source re-checked while writing the design document.
- **(rev 2)** marks a source added in revision 2, after the statistics and systems reviews (Appendix B of the design).
- Primary papers, official engineering blogs and official docs come first in each group.

## Industry practice

### Amazon

- Smith & Linden, *Two Decades of Recommender Systems at Amazon.com*, IEEE Internet Computing 2017 ([PDF](https://cdn.amazon.science/76/9e/7eac89c14a838746e91dde0a5e9f/two-decades-of-recommender-systems-at-amazon.pdf); [publication page](https://www.amazon.science/publications/two-decades-of-recommender-systems-at-amazon-com)). Item-to-item CF; scoring against expected counts; views vs purchases; time. Quotes verified against the PDF text **(verified)**.
- Linden, Smith & York, *Amazon.com Recommendations: Item-to-Item Collaborative Filtering*, 2003 ([IEEE](https://ieeexplore.ieee.org/document/1167344)).
- Kanase et al., *An Application of Causal Bandit to Content Optimization*, ORSUM@RecSys 2022 ([PDF](https://ceur-ws.org/Vol-3303/paper3.pdf)). Widget groups, Thompson sampling, view-through reward, diversity re-ranker.
- *P-Companion: diversified complementary product recommendation*, CIKM 2020 ([Amazon Science](https://amazon.science/publications/p-companion-a-principled-framework-for-diversified-complementary-product-recommendation)).
- *The history of Amazon's recommendation algorithm* ([Amazon Science](https://www.amazon.science/the-history-of-amazons-recommendation-algorithm)).
- US patent 8,620,767, *Recommendations based on items viewed during a current browsing session* ([PDF](https://patentimages.storage.googleapis.com/7f/f4/46/180e6d21860406/US8620767.pdf)).
- Prime Day deals features, "Keep shopping for" ([About Amazon](https://aboutamazon.com/news/retail/amazon-makes-shopping-prime-day-2024-deals-easier)). The "over 40 personalized deal features" wording is from a search snippet of a rotated page **[2nd]**.
- Homepage redesign ([About Amazon](https://www.aboutamazon.com/news/retail/amazon-homepage-redesign-features)); "About You" preferences ([About Amazon](https://www.aboutamazon.com/news/retail/amazon-about-you-personalization-preferences)); "Interests" ([About Amazon](https://www.aboutamazon.com/news/retail/artificial-intelligence-amazon-features-interest)).
- Amazon help: [Manage your browsing history](https://digprjsurvey.amazon.com/csad/help/node/GXPNZSZPM3UPM2VA); [Improve your recommendations](https://digprjsurvey.amazon.com/csad/help/node/GWXKS5URFHJUVUDN).
- Murat Demirbas, summary of the 2017 paper ([blog](https://muratbuffalo.blogspot.com/2017/07/paper-summary-two-decades-of.html)) **[2nd]**.
- Sharma, Hofman & Watts, *Estimating the Causal Impact of Recommendation Systems from Observational Data*, EC 2015 ([arXiv](https://arxiv.org/abs/1510.05569)): on Amazon logs, "at least 75% of this activity would likely occur in the absence of recommendations" **(verified)** (rev 2).
- Sharma, Hofman & Watts, *Split-door criterion*, 2016/2018 ([arXiv](https://arxiv.org/abs/1611.09414)): 50–80% of recommender-attributed traffic would have happened anyway, depending on the category **(verified)** (rev 2).

### Digikala

- TechRasa on Digikala's recommenders (30 Azar 1399) ([TechRasa](https://techrasa.com/fa/%D8%A7%D9%84%DA%AF%D9%88%D8%B1%DB%8C%D8%AA%D9%85%E2%80%8C%D9%87%D8%A7%DB%8C-%D9%87%D9%88%D8%B4%D9%85%D9%86%D8%AF-%D8%AF%DB%8C%D8%AC%DB%8C-%DA%A9%D8%A7%D9%84%D8%A7%D8%9B-%D8%A7%D8%B3%D8%AA%D8%B1%D8%A7/)).
- Digikala 1399 report ([Digikala Mag](https://www.digikala.com/mag/technology-infrastructure-and-users-behavior/)).
- Digikala 1403 report: personalized tab-based homepage ([Zoomit](https://www.zoomit.ir/tech-iran/447924-digikala-ai-smart-shopping-2024/)).
- The "Dia" assistant on local models ([Zoomit](https://www.zoomit.ir/report/471252-digikala-unveils-dia-ai-shopping-assistant/)).
- Incredible Offers ([Digikala Mag](https://www.digikala.com/mag/incredible-offers-introduction/)).
- Widget labels on page chrome ([Digikala Mag](https://www.digikala.com/mag/new-digikala-rewrite-project-launched/); [archived page](https://www.digikala.com/mag/%DB%B7-%D9%BE%DB%8C%D8%B4%D9%86%D9%87%D8%A7%D8%AF-%D9%88%DB%8C%DA%98%D9%87-%D8%AE%D8%B1%DB%8C%D8%AF-%D8%A7%D8%B2-%D8%AF%DB%8C%D8%AC%DB%8C%E2%80%8C%DA%A9%D8%A7%D9%84%D8%A7/)). Also strings read from digikala.com's JS bundles on 2026-12-01.
- Digikala privacy notice ([Digikala Mag](https://www.digikala.com/mag/حریم-خصوصی/)).
- Farmani, Ghaffari & Zandi Nasab 2021, UX of recommender systems (Digikala users) ([ATU](https://ims.atu.ac.ir/article_12859.html?lang=en)).
- RFM + K-means recommender on Digikala data, *Industrial Management Perspective* 13(2) ([SBU](https://jimp.sbu.ac.ir/article_103089.html)).
- Gap: no public engineering posts from Digikala, Basalam or Divar describe their recommender stack.

### Shopify

- Product recommendations in Search & Discovery ([Shopify Help](https://help.shopify.com/en/manual/online-store/search-and-discovery/product-recommendations)).
- Storefront API `productRecommendations` ([shopify.dev](https://shopify.dev/docs/api/storefront/latest/queries/productRecommendations)).
- Ajax Product Recommendations API ([shopify.dev](https://shopify.dev/docs/api/ajax/reference/product-recommendations)).
- Theme recommendations ([shopify.dev](https://shopify.dev/docs/storefronts/themes/product-merchandising/recommendations)).
- `recommendations` Liquid object ([shopify.dev](https://shopify.dev/docs/api/liquid/objects/recommendations)).
- Dawn theme source: `sections/related-products.liquid`, `assets/global.js` ([GitHub](https://github.com/Shopify/dawn)).
- Falk & Karako, *Optimizing product recommendations for millions of merchants*, RecSys 2022, DOI 10.1145/3523227.3547393 ([Crossref](https://api.crossref.org/works/10.1145%2F3523227.3547393)). Abstract only **[2nd]**.
- *How Shopify uses recommender systems to empower entrepreneurs* (2019) ([Shopify Engineering](https://shopify.engineering/how-shopify-uses-recommender-systems-to-empower-entrepreneurs)).
- Generative recommendations (2026) ([Shopify Engineering](https://shopify.engineering/generative-recommendations)); generative discovery (2026) ([Shopify Engineering](https://shopify.engineering/generative-discovery)); real-time ML embeddings ([Shopify Engineering](https://shopify.engineering/how-shopify-improved-consumer-search-intent-with-real-time-ml)).
- Network Intelligence ([Shopify Help](https://help.shopify.com/en/manual/online-store/storefront-search/search-and-discovery/product-recommendations); [community thread](https://community.shopify.dev/t/collection-filters-now-requires-shopify-network-intelligence/26333)).

### Alibaba, Allegro, Zalando, Pinterest, eBay, Netflix, others

- Wang et al., EGES, KDD 2018 ([arXiv](https://arxiv.org/abs/1803.02349)); DIN, KDD 2018 ([arXiv](https://arxiv.org/abs/1706.06978)); MIND, CIKM 2019 ([arXiv](https://arxiv.org/abs/1904.08030)); Swing and Surprise ([arXiv](https://arxiv.org/abs/2010.05525)).
- Allegro, *Suggest, complement, inspire* (2025) ([arXiv](https://arxiv.org/html/2508.03702v1)).
- Zalando, personalized ranking with a policy layer (2024) ([arXiv](https://arxiv.org/html/2409.02856v2)); GNN home recommendations ([Zalando Engineering](https://engineering.zalando.com/posts/2024/12/gnn-recommendations-zalando.html)); *Recommendations galore* (2016) ([Zalando Engineering](https://engineering.zalando.com/posts/2016/12/recommendations-galore-how-zalando-tech-makes-it-happen.html)).
- Pinterest: Pixie ([arXiv](https://arxiv.org/abs/1711.07601)); PinSage ([arXiv](https://arxiv.org/abs/1806.01973)); PinnerSage ([arXiv](https://arxiv.org/abs/2007.03634)).
- eBay, deep-learning retrieval for personalized recommendations ([eBay Innovation](https://innovation.ebayinc.com/stories/building-a-deep-learning-based-retrieval-system-for-personalized-recommendations/); [arXiv](https://arxiv.org/abs/2102.06156)).
- Netflix, page construction ([Netflix tech blog, mirror](https://gwern.net/doc/www/netflixtechblog.com/2f5717e8bbdc98d2caf5c7a972359fbb7e7c0b28.html)); GenPage 2026 ([arXiv](https://arxiv.org/pdf/2606.31031)).
- YouTube, *Deep Neural Networks for YouTube Recommendations* ([Google Research](https://research.google/pubs/deep-neural-networks-for-youtube-recommendations/)).
- Etsy recommendations platform ([ZenML summary](https://www.zenml.io/mlops-database/etsy-etsys-ml-platform-etsy-real-time-recommendations-platform-two-pass-ranking-with-reusable-ml-blocks-and-unified-recs)) **[2nd]**; Etsy item embeddings ([arXiv](https://arxiv.org/abs/1812.04407)).
- Instacart, LLM-assisted discovery ([Instacart](https://company.instacart.com/tech-innovation/our-early-journey-to-transform-instacart-s-discovery-recommendations-with-llms); [ZenML summary](https://www.zenml.io/llmops-database/llm-enhanced-search-and-discovery-for-grocery-e-commerce)) **[2nd]**: the original was geo-redirected.
- Wayfair visual complements ([Wayfair](https://www.aboutwayfair.com/tech-innovation/the-visual-complements-model-vics-complementary-product-recommendations-from-visual-cues)).
- Myntra, widget ranking with bandits and a DPP ([arXiv](https://arxiv.org/abs/2309.14046)); page layouts as bandit arms ([arXiv](https://arxiv.org/abs/1810.09558)); home-page content ranking ([arXiv](https://arxiv.org/abs/2305.05267)).
- NVIDIA Merlin, the four-stage recommender ([NVIDIA blog](https://developer.nvidia.com/blog/offline-to-online-feature-storage-for-real-time-recommendation-systems-with-nvidia-merlin/)).

### Vendors

- AWS Personalize e-commerce use cases ([AWS](https://docs.aws.amazon.com/personalize/latest/dg/ECOMMERCE-use-cases.html)); User-Personalization-v2 ([AWS](https://docs.aws.amazon.com/personalize/latest/dg/native-recipe-user-personalization-v2.html)).
- Google Vertex AI Search for commerce: models ([Google](https://docs.cloud.google.com/retail/docs/models)); creating models and data requirements ([Google](https://docs.cloud.google.com/retail/docs/create-models)).
- Algolia Recommend: overview ([Algolia](https://www.algolia.com/doc/guides/algolia-recommend/overview)); rules ([Algolia](https://www.algolia.com/doc/guides/algolia-recommend/how-to/rules)); event types ([Algolia](https://www.algolia.com/doc/guides/sending-events/concepts/event-types/)).
- Recombee recommendation logics ([Recombee](https://docs.recombee.com/recommendation_logics)).
- Nosto: glossary ([Nosto](https://help.nosto.com/en/articles/586470-recommendations-glossary)); creation workflow ([Nosto](https://help.nosto.com/en/articles/643265-recommendation-creation-and-edit-workflow)); filters ([Nosto](https://help.nosto.com/en/articles/586449-recommendation-filters)); attribution ([Nosto](https://help.nosto.com/en/articles/580609-conversion-attribution-and-definition)).
- Clerk.io best practices ([Clerk](https://help.clerk.io/platform/recommendations/best-practices/)).
- Bloomreach ([Bloomreach](https://documentation.bloomreach.com/discovery/docs/recommendations)); Constructor ([Constructor](https://docs.constructor.com/docs/products-recommendations-learn-about-recommendations)).
- Adobe Commerce product recommendations, behavioural data ([Adobe](https://experienceleague.adobe.com/en/docs/commerce-merchant-services/product-recommendations/getting-started/behavioral-data)).
- Dynamic Yield, direct vs assisted revenue ([Dynamic Yield](https://support.dynamicyield.com/hc/en-us/articles/360007279418)).
- BigCommerce product recommendations on Google's engine ([BigCommerce](https://docs.bigcommerce.com/developer/docs/beta/product-recommendations/overview)).
- WooCommerce `wc_get_related_products` ([reference](https://wp-kama.ru/plugin/woocommerce/function/wc_get_related_products)).
- Salla and Zid: no native recommendations found ([AlFinder](https://alfinder.ai/en/integration); [Entrepreneur ME](https://mena.entrepreneur.com/technology/zids-bold-moves-pioneering-omnichannel-commerce-in-saudi/482109)).

## Algorithms

### Baselines and reproducibility

- Dacrema, Cremonesi & Jannach, RecSys 2019 ([arXiv](https://arxiv.org/abs/1907.06902)); follow-up ([arXiv](https://arxiv.org/abs/1911.07698)).
- Rendle et al., *Neural Collaborative Filtering vs. Matrix Factorization Revisited*, RecSys 2020 ([arXiv](https://arxiv.org/abs/2005.09683)).
- Anelli et al., UMAP 2022 ([arXiv](https://arxiv.org/abs/2203.01155)).
- Ji et al., time-aware popularity, SIGIR 2020 ([arXiv](https://arxiv.org/abs/2005.13829)).

### Item-item and co-occurrence

- Dunning, *Accurate Methods for the Statistics of Surprise and Coincidence*, Computational Linguistics 19(1):61–74, 1993 ([ACL Anthology](https://aclanthology.org/J93-1003/)) **(verified)**.
- Apache Mahout, co-occurrence recommenders with LLR indicators ([docs mirror](https://apache.googlesource.com/mahout/+/master/docs/latest/tutorials/map-reduce/recommender/intro-cooccurrence-spark.md); the [original page](https://mahout.apache.org/docs/latest/tutorials/intro-cooccurrence-spark) returned 404 on 2026-12-01).
- McAuley, Pandey & Leskovec, substitutes and complements, KDD 2015 ([arXiv](https://arxiv.org/abs/1506.08839)).
- Christoffel et al. and Paudel et al., RP3beta ([DOI](https://doi.org/10.1145/2955101)).

### Linear models and matrix factorization

- Steck, EASE, WWW 2019 ([arXiv](https://arxiv.org/abs/1905.03375)).
- SANSA, RecSys 2023 ([GitHub](https://github.com/glami/sansa)).
- Hu, Koren & Volinsky, implicit-feedback ALS, ICDM 2008 ([DOI](https://doi.org/10.1109/ICDM.2008.22)).
- Rendle et al., BPR, UAI 2009 ([arXiv](https://arxiv.org/abs/1205.2618)); *Revisiting BPR*, RecSys 2024 ([arXiv](https://arxiv.org/abs/2409.14217)).
- `implicit` library ([GitHub](https://github.com/benfred/implicit)).

### Session-based and sequential

- Ludewig, Mauro, Latifi & Jannach, UMUAI 2021 ([arXiv](https://arxiv.org/abs/1910.12781); framework on [GitHub](https://github.com/rn5l/session-rec)).
- Ludewig & Jannach 2018 ([arXiv](https://arxiv.org/abs/1803.09587)); Jannach & Ludewig, RecSys 2017 ([DOI](https://doi.org/10.1145/3109859.3109872)).
- Latifi, Mauro & Jannach, Information Sciences 2021 ([arXiv](https://arxiv.org/abs/2011.03424)).
- Garg et al., STAN, SIGIR 2019 ([DOI](https://doi.org/10.1145/3331184.3331322)).
- GRU4Rec ([arXiv](https://arxiv.org/abs/1511.06939)); SASRec ([arXiv](https://arxiv.org/abs/1808.09781)); BERT4Rec ([arXiv](https://arxiv.org/abs/1904.06690)).
- Petrov & Macdonald 2022 ([arXiv](https://arxiv.org/abs/2207.07483)); Klenitskiy & Vasilev 2023 ([arXiv](https://arxiv.org/abs/2309.07602)); Hidasi & Czapp 2023 ([arXiv](https://arxiv.org/abs/2307.14956); [arXiv](https://arxiv.org/abs/2307.14951)).

### Content, hybrids and cold start

- Volkovs et al., DropoutNet, NeurIPS 2017 ([PDF](https://proceedings.neurips.cc/paper/2017/file/dbd22ba3bd0df8f385bdac3e9f8be207-Paper.pdf)).
- Yuan et al., ID vs. modality-based recommenders, SIGIR 2023 ([arXiv](https://arxiv.org/abs/2303.13835)).
- UniSRec, KDD 2022 ([arXiv](https://arxiv.org/abs/2206.05941)).

### User representation, re-ranking and bandits

- PinnerSage, KDD 2020 ([arXiv](https://arxiv.org/abs/2007.03634)).
- Covington et al., YouTube DNN, RecSys 2016 ([DOI](https://doi.org/10.1145/2959100.2959190)); Yi et al., sampling-bias-corrected two-tower, RecSys 2019 ([Google Research](https://research.google/pubs/sampling-bias-corrected-neural-modeling-for-large-corpus-item-recommendations/)).
- Steck, *Calibrated Recommendations*, RecSys 2018 ([DOI](https://doi.org/10.1145/3240323.3240372)).
- Carbonell & Goldstein, MMR, SIGIR 1998 ([PDF](https://www.cs.cmu.edu/~jgc/publication/MMR_DiversityBased_Reranking_SIGIR_1998.pdf)).
- Wilhelm et al., DPP diversity at YouTube, CIKM 2018 ([DOI](https://doi.org/10.1145/3269206.3272018)).
- Chapelle & Li, Thompson sampling, NIPS 2011 ([NeurIPS](https://papers.nips.cc/paper/2011/hash/e53a0a2978c28872a4505bdb51db06dc-Abstract.html)); Li et al., LinUCB, WWW 2010 ([arXiv](https://arxiv.org/abs/1003.0146)).

### Generative and LLM recommenders

- TIGER, NeurIPS 2023 ([arXiv](https://arxiv.org/abs/2305.05065)); HSTU, ICML 2024 ([arXiv](https://arxiv.org/abs/2402.17152)); survey ([arXiv](https://arxiv.org/abs/2507.06507)).
- Hou et al., LLMs as zero-shot rankers, ECIR 2024 ([arXiv](https://arxiv.org/abs/2305.08845)); Kang et al. 2023 ([arXiv](https://arxiv.org/abs/2305.06474)); LLM vs. conventional recommenders benchmark 2025 ([arXiv](https://arxiv.org/abs/2503.05493)).

## Evaluation and experimentation

- Ji et al., data leakage in recommender evaluation, TOIS 2023 ([arXiv](https://arxiv.org/abs/2010.11060)).
- Krichene & Rendle, sampled metrics, KDD 2020 ([arXiv](https://arxiv.org/abs/1912.02263)).
- Garcin et al., offline vs online evaluation at swissinfo, RecSys 2014 ([EPFL](https://infoscience.epfl.ch/record/210409)).
- Li et al., replay evaluation of bandits, WSDM 2011 ([arXiv](https://arxiv.org/abs/1003.5956)).
- Joachims et al., unbiased learning-to-rank, WSDM 2017 ([arXiv](https://arxiv.org/abs/1608.04468)).
- Kohavi et al., controlled experiments on the web, 2009 ([Springer](https://link.springer.com/article/10.1007/s10618-008-0114-1)); the 16σ²/δ² rule derived ([arXiv](https://arxiv.org/abs/2305.16459)).
- Deng, Xu, Kohavi & Walker, CUPED, WSDM 2013 ([ExP](https://exp-platform.com/cuped/)).
- Interleaving: [Spotify Confidence](https://confidence.spotify.com/glossary/interleaving); [DoorDash survey](https://careersatdoordash.com/blog/doordash-experimentation-with-interleaving-designs/).
- Chaney, Stewart & Engelhardt, *How Algorithmic Confounding in Recommendation Systems Increases Homogeneity and Decreases Utility*, RecSys 2018 ([arXiv](https://arxiv.org/abs/1710.11214)) **(verified)** (rev 2).
- Deng, Knoblich & Lu, *Applying the Delta Method in Metric Analytics*, KDD 2018 ([arXiv](https://arxiv.org/abs/1803.06336); [ar5iv, §3 "Decoding cluster randomization"](https://ar5iv.arxiv.org/html/1803.06336)): page-level metrics under user randomization, and the delta-method variance **(verified)** (rev 2).
- Fabijan et al., *Diagnosing Sample Ratio Mismatch in Online Controlled Experiments*, KDD 2019, DOI 10.1145/3292500.3330722 ([Microsoft Research](https://www.microsoft.com/en-us/research/articles/diagnosing-sample-ratio-mismatch-in-a-b-testing/)) (rev 2).
- Larsen et al., *Statistical Challenges in Online Controlled Experiments: A Review of A/B Testing Methodology*, 2023 ([arXiv](https://arxiv.org/abs/2212.11366)) (rev 2).
- Kohavi, Tang & Xu, *Trustworthy Online Controlled Experiments*, Cambridge University Press 2020, ch. 20 "Triggering for Improved Sensitivity" ([Cambridge](https://www.cambridge.org/core/books/abs/trustworthy-online-controlled-experiments/triggering-for-improved-sensitivity/DE6D8D3C58A6D75CA990615476EB22AF)) (rev 2).

## Infrastructure

- pgvector README: v0.8.7, exact vs. approximate search, filtering, iterative scans; Debian-only images ([GitHub](https://github.com/pgvector/pgvector)) **(verified)**. In this design pgvector is a Phase 3 trigger, not a Phase 2 dependency.
- Node.js v24.0.0 release notes: V8 13.6, `Float16Array` enabled on the global object ([Node.js](https://nodejs.org/en/blog/release/v24.0.0)) **(verified)**.
- ONNX Runtime Node binding: the README inside the npm package lists prebuilt binaries for Linux x64 and arm64 and says to build from source elsewhere ([npm](https://www.npmjs.com/package/onnxruntime-node)). We read the ELF headers of versions 1.30.0 and 1.31.1 on 2026-12-01: `libonnxruntime.so.1` needs `libc.so.6`, `ld-linux-x86-64.so.2` and `GLIBC_2.28`, so it does not load on musl (Alpine) **(verified)**. Licence MIT (package metadata).
- `@huggingface/transformers` 4.3.2 package metadata: Apache-2.0; depends on `onnxruntime-node` 1.30.0, `onnxruntime-web` pinned to the nightly `1.31.0-dev.20260914-8d85527a0`, `@huggingface/tokenizers` ^0.2.0 and `sharp` ^0.35.4 ([npm](https://www.npmjs.com/package/@huggingface/transformers)) **(verified)**. Registry metadata (rev 2): `onnxruntime-node` 1.30.0 is MIT, unpacks to 301 MB and runs an install script (`node ./script/install`); `@huggingface/tokenizers` 0.2.0 is Apache-2.0.
- A user report of transformers.js failing on a Node Alpine image, working on Node slim ([Hugging Face forum, Oct 2024](https://discuss.huggingface.co/t/huggingface-transformers-library-wont-run-under-node-alpine/112570)) **[2nd]**: anecdotal, consistent with the ELF check above.
- pgvector 0.8.0 release notes ([PostgreSQL news](https://www.postgresql.org/about/news/pgvector-080-released-2952/)); 0.8.2 security fix ([PostgreSQL news](https://www.postgresql.org/about/news/pgvector-082-released-3245)).
- Multi-tenant vector search under RLS ([pg_trickle](https://pgxn.org/dist/pg_trickle/0.36.0/blog/multi-tenant-vector-search-rls.html); [Render](https://render.com/articles/multi-tenant-rag-postgresql-pgvector)).
- Neon on `halfvec` ([Neon](https://neon.com/blog/dont-use-vector-use-halvec-instead-and-save-50-of-your-storage-cost)) and on exact-scan cost ([Neon](https://neon.tech/blog/optimizing-vector-search-performance-with-pgvector)).
- Vector data in Postgres and TOAST, PGConf EU 2025 ([slides](https://www.postgresql.eu/events/pgconfeu2025/sessions/session/6982/slides/789/PGConf%20EU%202025Vector%20data%20in%20Postgres.pdf)).
- pgvectorscale ([GitHub](https://github.com/timescale/pgvectorscale)).
- Collation drift between musl and glibc images: [docker-library/postgres#1004](https://github.com/docker-library/postgres/issues/1004) (musl supports only C/POSIX locales) **(verified)**; [PostgreSQL wiki, Locale data changes](https://wiki.postgresql.org/wiki/Locale_data_changes). Our spin databases use the libc provider with `en_US.utf8` (read-only `pg_database` query, 2026-12-01).
- Meilisearch: AI-powered recommendations and `/similar` ([docs](https://www.meilisearch.com/docs/capabilities/personalization/getting_started/recommendations)); [similar documents API](https://www.meilisearch.com/docs/reference/api/similar-documents/get-similar-documents-with-post); [user-provided embeddings](https://meilisearch.com/docs/capabilities/hybrid_search/how_to/search_with_user_provided_embeddings); [embedder settings](https://www.meilisearch.com/docs/reference/api/settings/get-embedders.md); [hybrid search overview](https://www.meilisearch.com/docs/capabilities/hybrid_search/overview.md); [hannoy vector store](https://www.meilisearch.com/docs/resources/internals/hannoy.md); [v1.13](https://www.meilisearch.com/docs/changelog/v1.13); [v1.25 personalization (Cohere)](https://www.meilisearch.com/docs/changelog/v1.25); [multi-tenancy guide](https://meilisearch.com/blog/multi-tenancy-guide); [updating](https://www.meilisearch.com/docs/resources/migration/updating).
- Redis 8 GA ([Redis](https://redis.io/blog/redis-8-ga/)); vector sets ([Redis](https://redis.io/docs/latest/develop/data-types/vector-sets/)).
- Qdrant multitenancy ([Qdrant](https://qdrant.tech/documentation/manage-data/multitenancy/)); Weaviate tenant states ([Weaviate](https://docs.weaviate.io/weaviate/manage-collections/tenant-states)).
- transformers.js v4 ([Hugging Face](https://huggingface.co/blog/transformersjs-v4)); ONNX Runtime threading ([ONNX Runtime](https://onnxruntime.ai/docs/performance/tune-performance/threading.html)); fast CPU embeddings ([Hugging Face](https://huggingface.co/blog/intel-fast-embedding)); Text Embeddings Inference ([Hugging Face](https://huggingface.co/docs/text-embeddings-inference/supported_models)).
- PostHog on ClickHouse vs Postgres ([PostHog](https://posthog.com/blog/clickhouse-vs-postgres)); PostgreSQL 17 partitioning ([docs](https://www.postgresql.org/docs/17/ddl-partitioning.html)).
- Next.js `'use cache: private'` ([docs](https://nextjs.org/docs/app/api-reference/directives/use-cache-private); [issue #85672](https://github.com/vercel/next.js/issues/85672)).
- Next.js `revalidateTag(tag, "max")`: stale-while-revalidate, "users receive stale content while fresh data loads in the background" ([docs](https://nextjs.org/docs/app/api-reference/functions/revalidateTag)); read in the Next 16.4.6 docs shipped in `node_modules` **(verified)** (rev 2).
- Meilisearch `huggingFace` embedder: local inference, "downloads the model automatically on first use", no API key, "best suited for self-hosted Meilisearch instances with small, static datasets"; no local-path option documented ([Meilisearch](https://www.meilisearch.com/docs/capabilities/hybrid_search/how_to/configure_huggingface_embedder)) **(verified)** (rev 2).
- Supply chain from Iran: Docker Hub 403 ([huecker](https://huecker.io/en/reasons.html)); Hugging Face access ([HF discussion](https://huggingface.co/meta-llama/Llama-3.1-8B-Instruct/discussions/65)) **[2nd]**; ArvanCloud sanctions ([US State Department](https://2021-2025.state.gov/designation-of-arvan-cloud-and-affiliates-that-have-aided-internet-censorship-in-iran/)); Iranian AI resellers ([Digiato on Liara](https://digiato.com/iran-technology-news/introducing-liara-artificial-intelligence-service); [Zoomit on AvalAI](https://www.zoomit.ir/pr/460866-aval-ai-services/)).

## Persian and multilingual embedding models

- FaMTEB, EMNLP Findings 2025 ([arXiv](https://arxiv.org/abs/2502.11571); [ACL Anthology](https://aclanthology.org/2025.findings-emnlp.614/)).
- multilingual-e5-base model card: MIT, 12 layers, 768 dimensions, 512 tokens, `query: ` for symmetric tasks ([Hugging Face](https://huggingface.co/intfloat/multilingual-e5-base)) **(verified)**; multilingual E5 technical report ([arXiv](https://arxiv.org/abs/2402.05672)).
- BGE-M3 ([Hugging Face](https://huggingface.co/BAAI/bge-m3)).
- jina-embeddings-v3, CC BY-NC 4.0 ([Hugging Face](https://huggingface.co/jinaai/jina-embeddings-v3)); jina-clip-v2, CC BY-NC ([Hugging Face](https://huggingface.co/jinaai/jina-clip-v2)).
- Hakim: closed weights, API discontinued ([Hugging Face](https://huggingface.co/MCINext/Hakim)) **(verified)**; paper ([arXiv](https://arxiv.org/abs/2505.08435)).
- Tooka-SBERT-V2 ([paper](https://aclanthology.org/2025.findings-ijcnlp.147); [Small](https://huggingface.co/PartAI/Tooka-SBERT-V2-Small); [Large](https://huggingface.co/PartAI/Tooka-SBERT-V2-Large)).
- Qwen3-Embedding ([arXiv](https://arxiv.org/html/2506.05176v3)); Yalda-Embedding ([arXiv](https://arxiv.org/html/2610.32933)).
- EmbeddingGemma ([Hugging Face blog](https://huggingface.co/blog/embeddinggemma); [model card](https://huggingface.co/google/embeddinggemma-300m)); Google's card ([ai.google.dev](https://ai.google.dev/gemma/docs/embeddinggemma/model_card), redirects to gemma.ai): 300M parameters, 768 dimensions with Matryoshka truncation to 512/256/128, a 2K context, 100+ languages, Gemma Terms of Use **(verified)** (rev 2); paper ([arXiv](https://arxiv.org/abs/2509.20354)).
- gte-multilingual-base: Apache-2.0, 305M, 768 dimensions, 8,192 tokens, "over 70 languages" with no language list on the card ([Hugging Face](https://huggingface.co/Alibaba-NLP/gte-multilingual-base)) **(verified)** (rev 2).
- snowflake-arctic-embed-m-v2.0: Apache-2.0; `fa` among its language tags ([Hugging Face](https://huggingface.co/Snowflake/snowflake-arctic-embed-m-v2.0)) **(verified)** (rev 2).
- multilingual-e5-small: MIT ([Hugging Face](https://huggingface.co/intfloat/multilingual-e5-small)) **(verified)** (rev 2).
- SigLIP 2 ([arXiv](https://arxiv.org/abs/2502.14786)); SigLIP on CPU ([AMD card](https://huggingface.co/AMD-PAVS-AI/siglip)); Immich smart search ([Immich](https://docs.immich.app/features/smart-search)).

## UX and trust

- Baymard: [cart cross-sells](https://baymard.com/blog/product-recommendations-cart); [alternatives vs supplements](https://baymard.com/blog/product-page-suggestions); [list item information](https://baymard.com/blog/product-page-suggestions-information); [no-results page](https://baymard.com/blog/no-results-page); [order confirmation](https://baymard.com/blog/order-confirmation-page).
- Nielsen Norman Group: [recommendation guidelines](https://www.nngroup.com/articles/recommendation-guidelines); [recommendation expectations](https://nngroup.com/articles/recommendation-expectations); [mobile carousels](https://www.nngroup.com/articles/mobile-carousels/).
- Aguirre et al., *Unraveling the personalization paradox*, Journal of Retailing 2015 ([Bath](https://researchportal.bath.ac.uk/en/publications/unraveling-the-personalization-paradox-the-effect-of-information-/)).
- Cramer et al., transparency in recommenders, UMUAI 2008 ([Springer](https://link.springer.com/article/10.1007/s11257-008-9051-3)); Tintarev & Masthoff, explanations, 2012 ([Utrecht](https://research-portal.uu.nl/en/publications/evaluating-the-effectiveness-of-explanations-for-recommender-syst/)).
- Gartner: [2019, creepy personalization](https://www.gartner.com/en/newsroom/press-releases/2019-03-11-gartner-survey-shows-brands-risk-losing-38-percent-of); [2025, regret](https://www.gartner.com/en/newsroom/press-releases/2025-06-03-gartner-survey-reveals-personalization-can-triple-the-likelihood-of-customer-regret-at-key-journey-points).
- Target and pregnancy predictions, Duhigg 2012 ([KDnuggets](https://www.kdnuggets.com/2012/02/how-companies-learn-your-secrets.html)) **[2nd]**.
- Filter bubbles: survey ([arXiv](https://arxiv.org/html/2407.01630v2)); feedback-loop simulation on Amazon data ([arXiv](https://arxiv.org/html/2510.14857v1)).
- web.dev: [optimize CLS](https://web.dev/articles/optimize-cls); [placeholders](https://web.dev/patterns/web-vitals-patterns/placeholders); [lazy loading](https://web.dev/lazy-loading-best-practices); [LCP and lazy loading](https://web.dev/articles/lcp-lazy-loading).

## Privacy and law

### Iran

- Electronic Commerce Law 1382, chapter 3 (Arts. 58–61) ([Edalatsara](https://edalatsara.com/rules/قانون-تجارت-الکترونیکی/فصل-سوم---حمایت-از-«‌داده-پیام»‌های-شخصی-‌(حمایت-از-داده---Data-Protection)-‌)); summary ([DLA Piper](https://www.dlapiperdataprotection.com/index.html?c=IR&t=law)).
- Data-protection bill status ([Tabnak](https://www.tabnak.ir/fa/news/1266116/بازمانده-دولت-دوازدهم-مامور-اجرای-لایحه-رازآلود-در-دولت-چهاردهم); [Digiato](https://digiato.com/tech/personal-data-protection-plan-in-parliment)); ARTICLE 19 on earlier drafts ([ARTICLE 19](https://www.article19.org/resources/irans-draft-data-protection-act-too-little-but-not-too-late)).
- Fake discounts and Consumer Rights Protection Law Art. 7 ([Aftab News](https://aftabnews.ir/fa/news/491608/فریب-مشتریان-با-حراج-جمعه-سیاه); [Mehr](https://www.mehrnews.com/news/6753085/چرا-تخفیف-در-ایران-معنای-واقعی-ندارد)).
- CRA resolution 3-270 on promotional SMS ([Entekhab](https://www.entekhab.ir/fa/news/866838/ارسال-پیامک-تبلیغاتی-و-اطلاع-رسانی-بدون-اجازه-ممنوع-است)).
- eNamad registration guide ([Zoomit](https://www.zoomit.ir/howto/178304-how-to-register-for-enamad/)).

### EU and UK (reference bar)

- EDPB Guidelines 1/2024 on legitimate interest, v2 ([EDPB](https://www.edpb.europa.eu/system/files/2026-11/edpb_guidelines_202401_legitimateinterest_v2_en.pdf)); EDPB guidelines on the DSA–GDPR interplay, v2 ([EDPB](https://www.edpb.europa.eu/system/files/2026-09/edpb_guidelines_202503_interplay-dsa-gdpr_v2_en.pdf)).
- CNIL cookies FAQ ([CNIL](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ?lang=en)); consolidated recommendation (Jan 2026) ([CNIL](https://cnil.fr/sites/default/files/2026-01/recommandation_cookies_consolidee.pdf)).
- WP251 on automated decisions and profiling ([Bird & Bird](https://www.twobirds.com/insights/2017/global/article-29-working-party-guidelines-on-automated-decision-making-and-profiling)); [ICO on automated decision-making](https://cy.ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/automated-decision-making-and-profiling/what-does-the-uk-gdpr-say-about-automated-decision-making-and-profiling).
- ICO Children's Code, Standard 12 ([ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/12-profiling/)).
- DSA Art. 27 and 38 ([Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/dsa-decoded-10-algorithmic-transparency-under-the-dsa-102mgg8)); Art. 19 exemption ([Prighter](https://prighter.com/resources/laws/dsa/articles/article-19)).
- Omnibus Directive: personalized pricing ([Baker McKenzie](https://connectontech.bakermckenzie.com/?p=951)); 30-day prior price ([iubenda](https://www.iubenda.com/en/blog/obligations-when-announcing-a-price-reduction-understanding-the-omnibus-directive)).
- Digital Fairness Act proposal, 11 Nov 2026 ([Osborne Clarke](https://www.osborneclarke.com/insights/proposed-eu-digital-fairness-act-targets-addictive-design-dark-patterns-and-unfair)). The details come from law-firm summaries, not the proposal text.

## Calibra code read for this design (facts about our system)

- `apps/api/app/services/catalog/product_listing.ts`: the `popularity` sort is `review_count DESC`.
- `apps/web/messages/bazaar/{fa,en}/catalog.json` (`sorts.popularity` = «پرفروش‌ترین» / "Best selling"), `apps/web/messages/{fa,en}.json` (`sortPopularity` = "Most reviewed" in the default template), and the ~20 storefront call sites of `sort: "popularity"`.
- `apps/web/messages/bazaar/{fa,en}/cart.json` and `apps/web/src/lib/page-models/cart.ts`: "Complete your cart", "Popular right now" and recently viewed on the cart page.
- `apps/web/src/templates/bazaar/catalog/no-results.tsx`: the no-results page's tips, category chips and best-seller rail.
- `apps/api/app/services/search/text.ts` (`foldSearchText`) and `apps/api/app/services/iran_text_normalize.ts` (a city-name normaliser).
- `apps/api/Dockerfile`: `node:24.14.0-alpine`, one image with api and worker roles, the `NODE_IMAGE` mirror knob; `apps/api/package.json`: `sharp` 0.35.6, no `@calibra/shared`.
- `apps/web/AGENTS.md`, "Known API gaps": category listings match direct links only; no guest order lookup on the success page.
- `apps/api/database/migrations/1750032000000_derived_stock_status.ts` and `apps/api/app/services/catalog/stock_availability.ts`: `products.stock_status`, the single derived availability column the sellable filter reads.
- `apps/api/database/migrations/1750013000000_create_audience_analytics_tables.ts`, `apps/api/app/services/audience/visit_ingest.ts`, `apps/api/AGENTS.md` (Audience analytics): pageviews keep only a path; 30-minute sessions; the privacy model.
- `apps/api/app/controllers/account/recently_viewed_controller.ts`: `RECENTLY_VIEWED_LIMIT = 50`.
- `apps/web/src/lib/recently-viewed.ts`: the guest list (`calibra.recently_viewed`, 30 entries, `{id, at}`).
- `apps/api/app/services/merchandising/deal_storefront_service.ts` and `catalog_sql.ts`: live deals and sale prices.
- `apps/web/src/templates/bazaar/home/sections.tsx` (`OfferGrids`), `apps/web/src/templates/bazaar/lib/home.ts` (`planCategorySections`), `apps/web/messages/bazaar/*/home.json`: today's 2×2 offer cards and copy.
- `apps/web/src/lib/page-models/product.ts` and `apps/web/src/lib/cart.ts` (`rankRelated`): today's related and cart suggestions.
- `apps/web/src/templates/bazaar/lib/filter-model.ts` (`niceRound`, `priceBuckets`): friendly price edges.
- `packages/composer/src/templates/bazaar/{home,product,listing}.ts`: section definitions (`deals_rail`, `offer_grids`, `best_sellers`, `recently_viewed`, `pdp_related`, `cat_ranked`, …).
- `apps/api/app/services/storefront_revalidate/tags.ts` and `apps/api/start/schedules.ts`: tag kinds and scheduled jobs.
- `apps/web/docs/performance.md` §3.6 and §9.4, and `apps/web/AGENTS.md`: holes, islands, the ~300 ms reveal cost, the BFF rules.
- `deploy/RUNBOOK.md`, `deploy/compose.yaml`, `apps/api/docker-compose.yml`, `.github/workflows/check.yml`, `deploy/caddy/Caddyfile`: host size, the Postgres image, CSP and access logs.

Read again for revision 2 (rev 2), to check the reviews' claims:

- `apps/api/app/services/shopper_context.ts` (`productCards()` preloads no deals) and `apps/api/app/transformers/product_transformer.ts` (unloaded deals mean "no deal").
- `apps/web/src/templates/bazaar/lib/product.ts` (`productHref` falls back to the numeric id) and `apps/api/app/services/audience/visit_ingest.ts` (`normalizePath`: digits → `:id`, 255 characters; `visitorHash` keyed with `APP_KEY`).
- `apps/web/src/lib/audience/beacon.tsx`, `beacon-guard.ts` (240 beacons per address per minute), `apps/web/src/app/api/visit/route.ts`; `apps/web/src/app/bazaar/[tenant]/[locale]/layout.tsx` (the beacon mounts only outside edit mode); `apps/web/src/app/%5F%5Feditor/start/route.ts` (the handoff runs on the shop's host).
- `apps/api/app/controllers/catalog/products_controller.ts` (the listing ends with `orderBy("id")`), `apps/api/app/services/merchandising/collection_rules.ts`, `deal_storefront_service.ts`.
- `apps/api/app/enums/order_status.ts`, `apps/api/app/controllers/checkout/submit_controller.ts` (cash on delivery and bank transfer → `on_hold`), the payments engine's sandbox refusal in production.
- `apps/api/config/queue.ts` (concurrency 2), `apps/api/config/cache.ts` (64 MB L1), `deploy/compose.yaml` (one worker on `default,imports,exports,messages`; Redis `maxmemory 512mb`, `volatile-lru`), `deploy/backup/backup.sh` (02:15 Tehran, no table exclusions), `deploy/cron/crontab` (`cart:purge`), `apps/api/start/schedules.ts`, `apps/api/app/services/audience/rollup.ts` (`postgres_admin`), `apps/api/app/jobs/listing_prices_job.ts`.
- `apps/api/app/services/search/meili_engine.ts` (`rankingRules`; `filterableAttributes` = `generation` only).
- `packages/composer/src/templates/bazaar/home.ts` (`deals_rail` and `offer_grids` in the default home composition).
- `apps/web/src/lib/client/recent-searches.ts` (`calibra:recent-searches`, 8 entries); `apps/api/database/migrations/1750012200000_create_shopper_retention_tables.ts` (one `recently_viewed_products` row per product, with `viewed_at`).
- `apps/web/next.config.ts` (the `catalog` cache profile revalidates at 300 s), `apps/web/src/app/internal/revalidate/route.ts` (`{ expire: 0 }`), `apps/web/docs/performance.md` §10.1, §10.6, §11.1 and §11.3.
