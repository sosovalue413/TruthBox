// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@fhenixprotocol/cofhe-contracts/FHE.sol";

contract TruthBox {
    enum Visibility {
        PublicAnonymous,
        SupportRoom,
        AiOnly
    }

    struct Post {
        string payloadURI;
        string preview;
        string category;
        bytes32 contentHash;
        Visibility visibility;
        uint64 createdAt;
        uint64 expiresAt;
        uint32 maxViews;
        uint32 views;
        uint32 support;
        uint32 relates;
        bool destroyed;
        euint32 anonCode;
        euint32 moodScore;
    }

    struct EncryptedComment {
        string payloadURI;
        bytes32 contentHash;
        address author;
        uint64 createdAt;
    }

    error EmptyPayload();
    error EmptyCategory();
    error InvalidVisibility();
    error InvalidBurnRule();
    error InvalidSupporter();
    error PayloadTooLarge();
    error PreviewTooLarge();
    error PreviewNotAllowed();
    error CategoryTooLarge();
    error CommentTooLarge();
    error ReportTooLarge();
    error AlreadySupported();
    error AlreadyRelated();
    error AlreadyReported();
    error AlreadyViewed();
    error PostMissing();
    error PostAlreadyDestroyed();
    error PostExpired();
    error NotPostOwner();
    error PrivatePostAccessDenied();

    uint256 public constant MAX_PAYLOAD_URI_BYTES = 512;
    uint256 public constant MAX_PREVIEW_BYTES = 280;
    uint256 public constant MAX_CATEGORY_BYTES = 64;
    uint256 public constant MAX_COMMENT_URI_BYTES = 512;
    uint256 public constant MAX_REPORT_URI_BYTES = 256;

    uint256 public postCount;

    mapping(uint256 => Post) private posts;
    mapping(uint256 => address) private postOwners;
    mapping(uint256 => EncryptedComment[]) private comments;
    mapping(uint256 => mapping(address => bool)) private supportedBy;
    mapping(uint256 => mapping(address => bool)) private relatedBy;
    mapping(uint256 => mapping(address => bool)) private reportedBy;
    mapping(uint256 => mapping(address => bool)) private viewedBy;
    mapping(uint256 => mapping(address => bool)) private supportAccess;
    mapping(uint256 => uint32) private reportCounts;

    event PostCreated(uint256 indexed postId, address indexed owner, bytes32 indexed contentHash, uint8 visibility, string category);
    event PostSupported(uint256 indexed postId, uint32 support);
    event PostRelated(uint256 indexed postId, uint32 relates);
    event PostViewed(uint256 indexed postId, uint32 views);
    event PostDestroyed(uint256 indexed postId);
    event CommentAdded(uint256 indexed postId, uint256 indexed commentId, bytes32 contentHash);
    event SupportAccessGranted(uint256 indexed postId, address indexed supporter);
    event PostReported(uint256 indexed postId, address indexed reporter, uint32 reports, string reasonURI);

    modifier existingPost(uint256 postId) {
        if (postId >= postCount) revert PostMissing();
        _;
    }

    modifier livePost(uint256 postId) {
        if (postId >= postCount) revert PostMissing();
        if (posts[postId].destroyed) revert PostAlreadyDestroyed();
        if (!_isLive(posts[postId])) revert PostExpired();
        _;
    }

    modifier canInteract(uint256 postId) {
        if (!_canInteract(postId, msg.sender)) revert PrivatePostAccessDenied();
        _;
    }

    function createPost(
        string calldata payloadURI,
        string calldata preview,
        string calldata category,
        bytes32 contentHash,
        InEuint32 calldata anonCode,
        InEuint32 calldata moodScore,
        uint8 visibility,
        uint64 expiresAt,
        uint32 maxViews
    ) external returns (uint256 postId) {
        if (bytes(payloadURI).length == 0) revert EmptyPayload();
        if (bytes(category).length == 0) revert EmptyCategory();
        if (bytes(payloadURI).length > MAX_PAYLOAD_URI_BYTES) revert PayloadTooLarge();
        if (bytes(category).length > MAX_CATEGORY_BYTES) revert CategoryTooLarge();
        if (visibility > uint8(Visibility.AiOnly)) revert InvalidVisibility();
        if (bytes(preview).length > MAX_PREVIEW_BYTES) revert PreviewTooLarge();
        if (bytes(preview).length > 0 && visibility != uint8(Visibility.PublicAnonymous)) revert PreviewNotAllowed();
        if (expiresAt > 0 && expiresAt <= block.timestamp) revert InvalidBurnRule();

        euint32 encryptedAnonCode = FHE.asEuint32(anonCode);
        euint32 encryptedMoodScore = FHE.asEuint32(moodScore);

        FHE.allowThis(encryptedAnonCode);
        FHE.allowSender(encryptedAnonCode);
        FHE.allowThis(encryptedMoodScore);
        FHE.allowSender(encryptedMoodScore);

        postId = postCount;
        posts[postId] = Post({
            payloadURI: payloadURI,
            preview: preview,
            category: category,
            contentHash: contentHash,
            visibility: Visibility(visibility),
            createdAt: uint64(block.timestamp),
            expiresAt: expiresAt,
            maxViews: maxViews,
            views: 0,
            support: 0,
            relates: 0,
            destroyed: false,
            anonCode: encryptedAnonCode,
            moodScore: encryptedMoodScore
        });
        postOwners[postId] = msg.sender;
        postCount++;

        emit PostCreated(postId, msg.sender, contentHash, visibility, category);
    }

    function addEncryptedComment(
        uint256 postId,
        string calldata payloadURI,
        bytes32 commentHash
    ) external livePost(postId) canInteract(postId) returns (uint256 commentId) {
        if (bytes(payloadURI).length == 0) revert EmptyPayload();
        if (bytes(payloadURI).length > MAX_COMMENT_URI_BYTES) revert CommentTooLarge();

        commentId = comments[postId].length;
        comments[postId].push(
            EncryptedComment({
                payloadURI: payloadURI,
                contentHash: commentHash,
                author: msg.sender,
                createdAt: uint64(block.timestamp)
            })
        );

        emit CommentAdded(postId, commentId, commentHash);
    }

    function supportPost(uint256 postId) external livePost(postId) canInteract(postId) {
        if (supportedBy[postId][msg.sender]) revert AlreadySupported();
        supportedBy[postId][msg.sender] = true;
        posts[postId].support += 1;
        emit PostSupported(postId, posts[postId].support);
    }

    function relateToPost(uint256 postId) external livePost(postId) canInteract(postId) {
        if (relatedBy[postId][msg.sender]) revert AlreadyRelated();
        relatedBy[postId][msg.sender] = true;
        posts[postId].relates += 1;
        emit PostRelated(postId, posts[postId].relates);
    }

    function recordView(uint256 postId) external livePost(postId) canInteract(postId) {
        if (viewedBy[postId][msg.sender]) revert AlreadyViewed();
        viewedBy[postId][msg.sender] = true;

        Post storage post = posts[postId];
        post.views += 1;
        emit PostViewed(postId, post.views);

        if (post.maxViews > 0 && post.views >= post.maxViews) {
            post.destroyed = true;
            emit PostDestroyed(postId);
        }
    }

    function destroyPost(uint256 postId) external existingPost(postId) {
        if (postOwners[postId] != msg.sender) revert NotPostOwner();
        if (posts[postId].destroyed) revert PostAlreadyDestroyed();
        posts[postId].destroyed = true;
        emit PostDestroyed(postId);
    }

    function grantSupportAccess(uint256 postId, address supporter) external livePost(postId) {
        if (postOwners[postId] != msg.sender) revert NotPostOwner();
        if (supporter == address(0)) revert InvalidSupporter();

        FHE.allow(posts[postId].anonCode, supporter);
        FHE.allow(posts[postId].moodScore, supporter);
        supportAccess[postId][supporter] = true;

        emit SupportAccessGranted(postId, supporter);
    }

    function reportPost(uint256 postId, string calldata reasonURI) external livePost(postId) canInteract(postId) {
        if (reportedBy[postId][msg.sender]) revert AlreadyReported();
        if (bytes(reasonURI).length == 0) revert EmptyPayload();
        if (bytes(reasonURI).length > MAX_REPORT_URI_BYTES) revert ReportTooLarge();

        reportedBy[postId][msg.sender] = true;
        reportCounts[postId] += 1;

        emit PostReported(postId, msg.sender, reportCounts[postId], reasonURI);
    }

    function getPost(
        uint256 postId
    )
        external
        view
        existingPost(postId)
        returns (
            string memory payloadURI,
            string memory preview,
            string memory category,
            bytes32 contentHash,
            uint8 visibility,
            uint64 createdAt,
            uint64 expiresAt,
            uint32 maxViews,
            uint32 views,
            uint32 support,
            uint32 relates,
            bool destroyed,
            bytes32 anonHandle,
            bytes32 moodHandle
        )
    {
        Post storage post = posts[postId];

        return (
            post.payloadURI,
            post.preview,
            post.category,
            post.contentHash,
            uint8(post.visibility),
            post.createdAt,
            post.expiresAt,
            post.maxViews,
            post.views,
            post.support,
            post.relates,
            post.destroyed,
            euint32.unwrap(post.anonCode),
            euint32.unwrap(post.moodScore)
        );
    }

    function getComment(
        uint256 postId,
        uint256 commentId
    )
        external
        view
        existingPost(postId)
        returns (string memory payloadURI, bytes32 contentHash, address author, uint64 createdAt)
    {
        EncryptedComment storage comment = comments[postId][commentId];
        return (comment.payloadURI, comment.contentHash, comment.author, comment.createdAt);
    }

    function commentCount(uint256 postId) external view existingPost(postId) returns (uint256) {
        return comments[postId].length;
    }

    function ownerOf(uint256 postId) external view existingPost(postId) returns (address) {
        return postOwners[postId];
    }

    function hasSupported(uint256 postId, address supporter) external view existingPost(postId) returns (bool) {
        return supportedBy[postId][supporter];
    }

    function hasRelated(uint256 postId, address relater) external view existingPost(postId) returns (bool) {
        return relatedBy[postId][relater];
    }

    function hasReported(uint256 postId, address reporter) external view existingPost(postId) returns (bool) {
        return reportedBy[postId][reporter];
    }

    function hasViewed(uint256 postId, address viewer) external view existingPost(postId) returns (bool) {
        return viewedBy[postId][viewer];
    }

    function reportCount(uint256 postId) external view existingPost(postId) returns (uint32) {
        return reportCounts[postId];
    }

    function hasSupportAccess(uint256 postId, address supporter) external view existingPost(postId) returns (bool) {
        return supportAccess[postId][supporter];
    }

    function isLive(uint256 postId) external view existingPost(postId) returns (bool) {
        Post storage post = posts[postId];
        bool expiredByTime = post.expiresAt > 0 && post.expiresAt <= block.timestamp;
        bool expiredByViews = post.maxViews > 0 && post.views >= post.maxViews;

        return !post.destroyed && !expiredByTime && !expiredByViews;
    }

    function _isLive(Post storage post) private view returns (bool) {
        bool expiredByTime = post.expiresAt > 0 && post.expiresAt <= block.timestamp;
        bool expiredByViews = post.maxViews > 0 && post.views >= post.maxViews;

        return !expiredByTime && !expiredByViews;
    }

    function _canInteract(uint256 postId, address actor) private view returns (bool) {
        Post storage post = posts[postId];

        if (post.visibility == Visibility.PublicAnonymous) return true;
        if (postOwners[postId] == actor) return true;
        if (post.visibility == Visibility.SupportRoom && supportAccess[postId][actor]) return true;

        return false;
    }
}
